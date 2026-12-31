import path from "node:path";
import { app, BrowserWindow, Menu, session, shell } from "electron";
import { DEFAULT_HOST_PORT, VITE_DEV_PORT } from "../../shared/ports";
import {
	backgroundWebPreferences,
	backgroundWindowOptions,
} from "./background-mode";
import { allowSources } from "./content-security-policy";
import { LOOPBACK_HOST, loopbackOrigin } from "./loopback";
import { CONTENT_SECURITY_POLICY } from "./server/security-headers";

const DEVELOPMENT_SOURCES = {
	// Vite's React refresh preamble is inline; production only runs bundled scripts.
	"script-src": ["'unsafe-inline'"],
	"connect-src": [`ws://${LOOPBACK_HOST}:${DEFAULT_HOST_PORT}`],
};

export function setContentSecurityPolicy() {
	const policy = app.isPackaged
		? CONTENT_SECURITY_POLICY
		: allowSources(CONTENT_SECURITY_POLICY, DEVELOPMENT_SOURCES);
	session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
		callback({
			responseHeaders: {
				...details.responseHeaders,
				"Content-Security-Policy": [policy],
			},
		});
	});
}

export function getAppIconPath() {
	// resources folder for production, src folder for development
	const isDev = !app.isPackaged;
	return isDev
		? path.join(app.getAppPath(), "resources", "logo.png")
		: path.join(process.resourcesPath, "logo.png");
}

/**
 * Origins the host window is allowed to sit on: the built-in server in
 * production, plus the Vite dev server in development. Anything else is either
 * a bug or an attempt to move the window somewhere it shouldn't be — and this
 * window holds the control token, so "somewhere else" means handing host
 * control to whatever loaded.
 */
function trustedWindowOrigins(serverPort: number): string[] {
	const origins = [loopbackOrigin(serverPort)];
	if (!app.isPackaged) origins.push(loopbackOrigin(VITE_DEV_PORT));
	return origins;
}

function isTrustedWindowUrl(url: string, serverPort: number): boolean {
	try {
		return trustedWindowOrigins(serverPort).includes(new URL(url).origin);
	} catch {
		return false;
	}
}

/**
 * Refuse in-place navigation away from the app, and never let the app spawn a
 * second BrowserWindow. Nothing in the UI currently tries either, but the
 * default Electron behaviour for both is to silently succeed with default
 * webPreferences — so these are the guards that keep a future bug from
 * escalating into "arbitrary page running inside the app shell".
 *
 * External links still work: they are handed to the user's real browser.
 */
function applyNavigationGuards(win: BrowserWindow, serverPort: number) {
	win.webContents.on("will-navigate", (event, url) => {
		if (isTrustedWindowUrl(url, serverPort)) return;
		event.preventDefault();
		console.warn("[electron] blocked in-app navigation to", url);
	});

	win.webContents.setWindowOpenHandler(({ url }) => {
		// Only ever hand https:// to the OS. Anything else (file:, custom
		// schemes) is refused outright rather than passed to the shell.
		if (url.startsWith("https://")) void shell.openExternal(url);
		else console.warn("[electron] blocked window.open to", url);
		return { action: "deny" };
	});

	// A webview tag would come with its own webPreferences; the app has none, so
	// refuse to configure one rather than let it inherit anything.
	win.webContents.on("will-attach-webview", (event) => {
		event.preventDefault();
		console.warn("[electron] blocked webview attach");
	});
}

export function createMainWindow(serverPort: number) {
	const iconPath = getAppIconPath();

	// Electron's default File/Edit/View menu is drawn inside the window on Linux
	// and Windows, which doesn't belong in this UI. On macOS the same menu lives
	// in the system bar and carries the standard Quit/Hide items users expect, so
	// it stays. Chromium keeps clipboard and text-editing shortcuts working in
	// web content without it.
	if (process.platform !== "darwin") {
		Menu.setApplicationMenu(null);
	}

	const win = new BrowserWindow({
		width: 980,
		height: 800,
		minWidth: 860,
		minHeight: 600,
		title: "DiscoFish",
		// hiddenInset insets the traffic lights on macOS. Elsewhere there are no
		// traffic lights to inset, and hiding the bar would leave no way to close
		// or move the window, so keep the native decorations.
		...(process.platform === "darwin"
			? { titleBarStyle: "hiddenInset" as const }
			: {}),
		backgroundColor: "#020617",
		icon: iconPath,
		...backgroundWindowOptions(),
		webPreferences: {
			...backgroundWebPreferences(),
			nodeIntegration: false,
			contextIsolation: true,
			sandbox: true,
			// __dirname at runtime: dist/main/lib
			// preload output: dist/main/preload.js
			preload: path.join(__dirname, "..", "preload", "preload.js"),
		},
	});

	applyNavigationGuards(win, serverPort);
	if (process.platform === "darwin") {
		win.on("leave-full-screen", () => {
			// Electron can leave DOM fullscreen pending after the native transition.
			// Reapplying the current zoom synchronizes renderer visual properties.
			win.webContents.setZoomFactor(win.webContents.getZoomFactor());
		});
	}

	return win;
}
