import fsp from "node:fs/promises";
import path from "node:path";
import { loadIcon } from "./app-icons";
import {
	type AppImageMounts,
	imageRunningFrom,
	loadAppImageMounts,
} from "./appimage-mounts";
import { isGenericLauncher, parseKeyFileGroup } from "./desktop-entry";
import {
	type DesktopApp,
	loadDesktopApps,
	loadFlatpakApps,
	loadLauncherApps,
	withProcessNames,
} from "./installed-apps";
import { isPresent } from "./is-present";
import {
	createParentLookup,
	exeBasename,
	executableName,
	listPids,
	readExe,
	readProc,
} from "./processes";

/**
 * Enumerates running desktop applications.
 *
 * Linux has no equivalent of macOS's SCShareableContent: an app that isn't
 * playing has no presence in the audio graph at all — a running-but-silent
 * Firefox has no PipeWire client and no node. So the app list is built from
 * running processes matched against installed .desktop entries, and capture
 * attaches to the app's stream if and when it starts playing.
 */
export type RunningApp = Omit<
	DesktopApp,
	"icon" | "isPlainLauncher" | "flatpakId" | "launcherPath"
> & {
	/** Pid of the app's root process (not a helper/renderer child). */
	pid: number;
	/** Base64 PNG, matching the format the macOS helper sends. */
	icon?: string;
	/** App id of an installed Flatpak, whose streams its sandbox names. */
	flatpakId?: string;
};

type KnownApps = {
	byBinary: Map<string, DesktopApp>;
	byFlatpakId: Map<string, DesktopApp>;
	byLauncherPath: Map<string, DesktopApp>;
	appImageMounts: AppImageMounts;
};

type AppProcess = { pid: number; binary: string; app: DesktopApp };

const DBUS_PROXY = "xdg-dbus-proxy";

async function loadKnownApps(): Promise<KnownApps> {
	const [desktopApps, byFlatpakId, byLauncherPath, appImageMounts] =
		await Promise.all([
			loadDesktopApps(),
			loadFlatpakApps(),
			loadLauncherApps(),
			loadAppImageMounts(),
		]);
	return {
		byBinary: withProcessNames(desktopApps),
		byFlatpakId,
		byLauncherPath,
		appImageMounts,
	};
}

/** The app id of the Flatpak sandbox a process runs in, if any. */
async function readFlatpakId(pid: number): Promise<string | null> {
	const info = await readProc(pid, "root/.flatpak-info");
	if (info === null) return null;
	return parseKeyFileGroup(info, "Application").name || null;
}

const MAX_PROCESS_NAME_LENGTH = 15;
const COMMAND_WORDS_NAMING_SCRIPT = 3;

// A script's exe is its interpreter, so only comm names it, and comm is cut short.
// The command line tells it from a helper whose name merely starts the same way.
async function binaryCutToProcessName(
	pid: number,
	processName: string | null,
	byBinary: Map<string, DesktopApp>,
): Promise<string | undefined> {
	if (processName?.length !== MAX_PROCESS_NAME_LENGTH) return undefined;
	const candidates = [...byBinary.keys()].filter(
		(binary) => binary.slice(0, MAX_PROCESS_NAME_LENGTH) === processName,
	);
	if (candidates.length === 0) return undefined;
	const commandLine = (await readProc(pid, "cmdline")) ?? "";
	const launched = commandLine
		.split("\0")
		.slice(0, COMMAND_WORDS_NAMING_SCRIPT)
		.map((word) => path.basename(word).toLowerCase());
	return candidates.find((binary) => launched.includes(binary));
}

function readLink(file: string): Promise<string | null> {
	return fsp.readlink(file).catch(() => null);
}

/**
 * Files a process runs or holds open: its executable, the start of its command
 * line resolved where it runs, and open files, where a shell keeps its script
 * even after the script changes directory.
 */
async function pathsUsedBy(pid: number): Promise<string[]> {
	const [exe, commandLine, cwd, fds] = await Promise.all([
		readLink(`/proc/${pid}/exe`),
		readProc(pid, "cmdline"),
		readLink(`/proc/${pid}/cwd`),
		fsp.readdir(`/proc/${pid}/fd`).catch((): string[] => []),
	]);
	const words = (commandLine ?? "")
		.split("\0")
		.slice(0, COMMAND_WORDS_NAMING_SCRIPT)
		.filter(Boolean)
		.map((word) => path.resolve(cwd ?? "/", word));
	const openFiles = await Promise.all(
		fds.map((fd) => readLink(`/proc/${pid}/fd/${fd}`)),
	);
	return [exe, ...words, ...openFiles].filter(isPresent);
}

async function appRunningLauncher(
	pid: number,
	byLauncherPath: Map<string, DesktopApp>,
): Promise<DesktopApp | undefined> {
	const paths = await pathsUsedBy(pid);
	return paths.map((file) => byLauncherPath.get(file)).find(isPresent);
}

async function identifyAppProcess(
	pid: number,
	{ byBinary, byFlatpakId, byLauncherPath, appImageMounts }: KnownApps,
): Promise<AppProcess | null> {
	const [exe, comm, flatpakId] = await Promise.all([
		readExe(pid),
		readProc(pid, "comm"),
		readFlatpakId(pid),
	]);
	// A Flatpak's command is often a script that hands over to a program with
	// another name, so its sandbox, not a name, says which app a process is.
	const sandboxApp = flatpakId && byFlatpakId.get(flatpakId);
	// flatpak runs the app's D-Bus proxy in a sandbox of its own, which starts
	// none of the app's processes.
	const isDBusProxy = exe !== null && executableName(exe) === DBUS_PROXY;
	if (sandboxApp && !isDBusProxy) {
		return { pid, binary: sandboxApp.binary, app: sandboxApp };
	}
	const processName = comm?.trim().toLowerCase() ?? null;
	const names = [
		exe && imageRunningFrom(exe, appImageMounts),
		exe && executableName(exe),
		processName,
	];
	// Outside its sandbox, no process is a Flatpak app, whatever its name.
	const isUnsandboxedApp = (name: string | null) =>
		name !== null && byBinary.get(name)?.flatpakId === null;
	// A generic launcher name never names an app, but a program started through
	// a link with that name, as an AppImage's AppRun often is, is still named by
	// its executable or image.
	const binary =
		names.filter((name) => !isGenericLauncher(name)).find(isUnsandboxedApp) ??
		(await binaryCutToProcessName(pid, processName, byBinary));
	const app = binary && byBinary.get(binary);
	if (app && app.flatpakId === null) return { pid, binary, app };
	if (!names.some(isGenericLauncher)) return null;
	const launcherApp = await appRunningLauncher(pid, byLauncherPath);
	return launcherApp
		? { pid, binary: launcherApp.binary, app: launcherApp }
		: null;
}

export type AppBinaryLookup = {
	/** The binary of the app the list shows a process as, else its executable's. */
	binaryOf: (pid: number) => Promise<string | null>;
	/** The binaries binaryOf has returned from an app. */
	appBinaries: ReadonlySet<string>;
};

/**
 * Looks processes up the way the app list does, so a Flatpak's sandbox, an
 * AppImage or a game's start script is known by its app's binary.
 */
export function createAppBinaryLookup(): AppBinaryLookup {
	let known: Promise<KnownApps> | undefined;
	const appBinaries = new Set<string>();
	return {
		binaryOf: async (pid) => {
			known ??= loadKnownApps();
			const identified = await identifyAppProcess(pid, await known);
			if (!identified) return exeBasename(pid);
			appBinaries.add(identified.binary);
			return identified.binary;
		},
		appBinaries,
	};
}

/** A process whose ancestor runs the same binary is a helper child. */
async function keepTreeRoots(processes: AppProcess[]): Promise<AppProcess[]> {
	const appByPid = new Map(processes.map((p) => [p.pid, p.app]));
	const parentOf = createParentLookup();
	const parents = await Promise.all(processes.map((p) => parentOf(p.pid)));
	return processes.filter((process, i) => {
		const parent = parents[i];
		return parent === null || appByPid.get(parent) !== process.app;
	});
}

function lowestPidPerApp(roots: AppProcess[]): Map<string, AppProcess> {
	const chosen = new Map<string, AppProcess>();
	for (const root of roots) {
		const existing = chosen.get(root.app.name);
		if (!existing || root.pid < existing.pid) chosen.set(root.app.name, root);
	}
	return chosen;
}

/**
 * Running apps that have a launchable .desktop entry.
 *
 * Multi-process apps (Firefox's content processes, Electron renderers) appear
 * many times over; only the root of each process tree is kept, so the picker
 * shows one "Firefox", not a dozen.
 */
export async function listRunningApps(): Promise<RunningApp[]> {
	const known = await loadKnownApps();
	if (known.byBinary.size === 0 && known.byLauncherPath.size === 0) return [];

	const pids = await listPids();
	const identified = await Promise.all(
		pids.map((pid) => identifyAppProcess(pid, known)),
	);
	const appProcesses = identified.filter(isPresent);
	const roots = await keepTreeRoots(appProcesses);
	const chosen = [...lowestPidPerApp(roots).values()];

	const apps = await Promise.all(
		chosen.map(async ({ pid, binary, app }) => ({
			name: app.name,
			binary,
			pid,
			icon: await loadIcon(app.icon),
			flatpakId: app.flatpakId ?? undefined,
		})),
	);
	return apps.sort((a, b) => a.name.localeCompare(b.name));
}
