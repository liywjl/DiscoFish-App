import path from "node:path";
import { createDiagnostics } from "@discofish/protocol";
import { resolveIrohBinary } from "discofish-iroh-transport";
import { app, BrowserWindow, dialog, nativeImage } from "electron";
import squirrelStartup from "electron-squirrel-startup";
import { generateControlToken } from "../server/http/control-auth";
import { loopbackOrigin } from "../shared/loopback";
import { DEFAULT_HOST_PORT, VITE_DEV_PORT } from "../shared/ports";
import { registerAutomation } from "./automation/setup";
import { createHostRuntime, type HostRuntime } from "./host-runtime";
import { createRecorder, type Recorder } from "./recorders";
import { resolveMacRecorderPath } from "./recorders/mac-recorder";
import { allowWindowsLoopbackCapture } from "./recorders/windows-recorder";
import { isInBackground } from "./window/background-mode";
import { registerControlTokenIpc } from "./window/control-token-ipc";
import { createHostIpc } from "./window/host-ipc";
import { offerMoveToApplications } from "./window/install-location";
import { createQuitHandler, unlessAbandoned } from "./window/quit";
import { describeStartupFailure } from "./window/startup-failure";
import { registerSupportReportSave } from "./window/support-report-save";
import { registerSystemActions } from "./window/system-actions";
import {
	createMainWindow,
	getAppIconPath,
	setContentSecurityPolicy,
} from "./window/window";

const diagnostics = createDiagnostics();
const SERVER_PORT = DEFAULT_HOST_PORT;
const profileDirectory = app.commandLine.getSwitchValue("user-data-dir");
if (profileDirectory) app.setPath("userData", path.resolve(profileDirectory));
if (isInBackground()) app.dock?.hide();
/**
 * Listener pages use Vite's same-origin WebSocket proxy in development.
 * Retain explicit localhost allowances for development clients that connect
 * directly to the audio server on 3456. Production serves both from 3456,
 * so this list is empty and only same-origin listeners get through.
 */
const DEV_ORIGINS = app.isPackaged
	? []
	: [`http://localhost:${VITE_DEV_PORT}`, `http://127.0.0.1:${VITE_DEV_PORT}`];
// Secret proving "I am the local host machine", minted once per launch. Handed
// to the audio server, the capture helper (via its connect URL) and the desktop
// renderer (via preload). Never persisted, never sent to listeners.
const CONTROL_TOKEN = generateControlToken();
const HOST_ORIGIN = loopbackOrigin(
	app.isPackaged ? SERVER_PORT : VITE_DEV_PORT,
);

/**
 * webContents id of the genuine host window. The control token is handed out
 * over IPC only to this one sender — nothing else in the app should ever ask,
 * and if something does, it isn't the host UI.
 */
let hostWebContentsId: number | null = null;
const hostIpc = createHostIpc({
	hostId: () => hostWebContentsId,
	hostOrigin: HOST_ORIGIN,
});
registerSystemActions(hostIpc);
registerSupportReportSave(hostIpc);
registerControlTokenIpc({ hostIpc, token: CONTROL_TOKEN });

let automation: ReturnType<typeof registerAutomation> | undefined;
let runtime: HostRuntime | null = null;
let hostReady = false;
let isQuitting = false;
const keepsRunningWithoutWindows = process.platform === "darwin";

function createDesktopRecorder(): Recorder {
	const recorder = createRecorder({
		serverPort: SERVER_PORT,
		controlToken: CONTROL_TOKEN,
		defaultHelperPath: () =>
			resolveMacRecorderPath({
				appPath: app.getAppPath(),
				resourcesPath: process.resourcesPath,
				isPackaged: app.isPackaged,
			}),
	});
	recorder.on("error", () => diagnostics.record("helper.failure"));
	recorder.on("restarting", (attempt, delayMs) => {
		diagnostics.record("helper.restarting", { attempt, delayMs });
		console.log(
			`[main] capture helper restarting (attempt ${attempt}, delay ${delayMs}ms)`,
		);
	});
	return recorder;
}

function setDockIcon() {
	if (process.platform !== "darwin") return;
	const dockIcon = nativeImage.createFromPath(getAppIconPath());
	// app.dock is typed optional as of Electron 29 — it's absent on non-macOS
	// builds and when the app runs without a dock (e.g. accessory mode).
	if (!dockIcon.isEmpty()) {
		app.dock?.setIcon(dockIcon);
	} else {
		console.warn("[electron] Failed to load macOS dock icon");
	}
}

async function bootstrap() {
	if (offerMoveToApplications()) return;

	// Set CSP headers before any window is created
	setContentSecurityPolicy();
	const recorder = createDesktopRecorder();
	if (process.platform === "win32") allowWindowsLoopbackCapture();
	setDockIcon();

	runtime = createHostRuntime({
		diagnostics,
		port: SERVER_PORT,
		controlToken: CONTROL_TOKEN,
		configDirectory: app.getPath("userData"),
		recorder,
		p2p: true,
		iroh: {
			executable: resolveIrohBinary(app.getAppPath(), {
				resourcesPath: process.resourcesPath,
				isPackaged: app.isPackaged,
			}),
		},
		devOrigins: DEV_ORIGINS,
		onRecorderNeeded: () => diagnostics.record("helper.requested"),
		onError: (code, message) => {
			console.error(`[main] ${code}:`, message);
			runtime?.server.broadcastError(code, message);
		},
	});

	const win = createHostWindow();
	await runtime.server.ready;
	automation = registerAutomation({
		hostIpc,
		port: SERVER_PORT,
		controlToken: CONTROL_TOKEN,
		sourceKinds: recorder.capabilities.sourceKinds,
	});

	// If P2P mode was on when the app last quit, come back up announced on the
	// same pairing code.
	runtime.p2p?.restore();
	runtime.iroh?.restore();

	hostReady = true;
	await loadHost(win);
}

function openHostWindow() {
	return loadHost(createHostWindow());
}

function createHostWindow() {
	const win = createMainWindow(SERVER_PORT);
	// Must be set before loadURL: the preload asks for the token as the renderer
	// starts, and an unrecognised sender is answered with an empty string.
	hostWebContentsId = win.webContents.id;
	win.webContents.on("render-process-gone", () =>
		diagnostics.record("renderer.exited"),
	);

	const showsDevTools = !app.isPackaged && !isInBackground();

	// Always open DevTools in dev, even if navigation fails.
	if (showsDevTools) {
		win.webContents.openDevTools({ mode: "detach" });
	}

	win.webContents.on(
		"did-fail-load",
		(_evt, errorCode, errorDescription, validatedURL) => {
			console.error(
				"[electron] did-fail-load",
				errorCode,
				errorDescription,
				validatedURL,
			);
		},
	);
	return win;
}

function loadHost(win: BrowserWindow) {
	return unlessAbandoned(
		win.loadURL(`${HOST_ORIGIN}/host`),
		() => isQuitting || win.isDestroyed(),
	);
}

if (squirrelStartup) {
	app.quit();
} else {
	app
		.whenReady()
		.then(bootstrap)
		.catch((error: unknown) => {
			console.error("[main] startup failed:", error);
			dialog.showErrorBox(
				"DiscoFish couldn't start",
				describeStartupFailure(error, SERVER_PORT),
			);
			app.quit();
		});
}

app.on("before-quit", () => {
	isQuitting = true;
});
app.on(
	"before-quit",
	createQuitHandler({
		tasks: [
			{
				name: "automation",
				close: async () => {
					await automation?.close();
					automation = undefined;
				},
			},
			{
				name: "host",
				close: async () => {
					await runtime?.close();
					runtime = null;
				},
			},
		],
		quit: () => app.quit(),
		log: (message, error) => {
			if (error) console.error(`[quit] ${message}`, error);
			else console.log(`[quit] ${message}`);
		},
	}),
);
app.on("will-quit", () => console.log("[quit] will-quit"));
app.on("quit", (_event, exitCode) => console.log(`[quit] quit (${exitCode})`));

app.on("window-all-closed", () => {
	if (!keepsRunningWithoutWindows) app.quit();
});

app.on("activate", () => {
	const hasWindow = BrowserWindow.getAllWindows().length > 0;
	if (!hostReady || hasWindow) return;
	openHostWindow().catch((error: unknown) =>
		console.error("[main] failed to reopen the host window:", error),
	);
});
