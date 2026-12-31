import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
	execToBinary,
	genericLauncherPath,
	isLaunchableApp,
	parseDesktopEntry,
} from "./desktop-entry";
import { isPresent } from "./is-present";
import { xdgDataDirs } from "./xdg-data-dirs";

export type DesktopApp = {
	/** Display name from the .desktop entry, e.g. "Firefox". */
	name: string;
	/** Executable basename from Exec=, e.g. "firefox". */
	binary: string;
	/** Raw Icon= value: either an absolute path or an icon-theme name. */
	icon: string | null;
	isPlainLauncher: boolean;
	/** App id of an installed Flatpak, whose processes all run in its sandbox. */
	flatpakId: string | null;
	/** Full path of a launcher script whose name alone says nothing, e.g. start.sh. */
	launcherPath: string | null;
};

// A launcher naming one of these doesn't identify a program: every other script
// running under it would show up as this app.
const SCRIPT_INTERPRETER =
	/^(python[\d.]*|node|nodejs|ruby[\d.]*|perl[\d.]*|php[\d.]*|lua[\d.]*|java|bash|sh|dash|zsh)$/;
// Nor does one that hands a link to another app, as Heroic's game shortcuts do.
// On sway or Hyprland xdg-open stays running as the parent of what it opened.
const LINK_OPENER = /^(xdg-open|gio|gtk-launch|kde-open5?|exo-open)$/;

function identifiesProgram(binary: string): boolean {
	return !SCRIPT_INTERPRETER.test(binary) && !LINK_OPENER.test(binary);
}
type DesktopDirectory = { modifiedAt: number; apps: DesktopApp[] };
const desktopDirectoryCache = new Map<string, DesktopDirectory>();

function desktopDirs(): string[] {
	const home = os.homedir();
	return [
		...xdgDataDirs().map((dir) => path.join(dir, "applications")),
		path.join(home, ".local/share/applications"),
		"/usr/share/applications",
		"/usr/local/share/applications",
		"/var/lib/flatpak/exports/share/applications",
		path.join(home, ".local/share/flatpak/exports/share/applications"),
		"/var/lib/snapd/desktop/applications",
	];
}

async function listDesktopFiles(dir: string): Promise<string[]> {
	const files = await fsp.readdir(dir).catch((): string[] => []);
	return files
		.filter((file) => file.endsWith(".desktop"))
		.map((file) => path.join(dir, file));
}

function hasNoArguments(exec: string): boolean {
	const [, ...args] = exec.trim().split(/\s+/);
	return args.every((arg) => arg.startsWith("%"));
}

async function readDesktopApp(file: string): Promise<DesktopApp | null> {
	const text = await fsp.readFile(file, "utf8").catch(() => null);
	if (text === null) return null;
	const entry = parseDesktopEntry(text);
	if (!isLaunchableApp(entry)) return null;
	const launcherPath = genericLauncherPath(entry);
	// A generic script that can't be located can't tell its app from any other.
	if (launcherPath === null) return null;
	const binary = launcherPath
		? path.basename(launcherPath).toLowerCase()
		: execToBinary(entry.Exec);
	if (!binary) return null;
	return {
		name: entry.Name,
		binary,
		icon: entry.Icon ?? null,
		isPlainLauncher: hasNoArguments(entry.Exec),
		flatpakId: entry["X-Flatpak"] || null,
		launcherPath: launcherPath ?? null,
	};
}

async function loadDirectoryApps(dir: string): Promise<DesktopApp[]> {
	const modifiedAt = await fsp.stat(dir).then(
		(stats) => stats.mtimeMs,
		() => null,
	);
	if (modifiedAt === null) return [];
	const cached = desktopDirectoryCache.get(dir);
	if (cached?.modifiedAt === modifiedAt) return cached.apps;

	const files = await listDesktopFiles(dir);
	const apps = (await Promise.all(files.map(readDesktopApp)))
		.filter(isPresent)
		.filter(({ binary }) => identifiesProgram(binary));
	desktopDirectoryCache.set(dir, { modifiedAt, apps });
	return apps;
}

/**
 * Whether an entry names a running program better than the one found first.
 * A game launched through Steam or a web app through a browser isn't the app
 * itself, and shouldn't name it, so a plain launcher beats those.
 */
function namesProgramBetter(app: DesktopApp, existing: DesktopApp): boolean {
	// Outside its sandbox no process is a Flatpak app, so when the same program
	// is also installed as a Flatpak, only the ordinary install names it.
	const isFlatpak = app.flatpakId !== null;
	if (isFlatpak !== (existing.flatpakId !== null)) return !isFlatpak;
	return app.isPlainLauncher && !existing.isPlainLauncher;
}

/** binary basename → app, for every launchable installed app. */
export async function loadDesktopApps(
	directories = desktopDirs(),
): Promise<Map<string, DesktopApp>> {
	const appsPerDirectory = await Promise.all(
		[...new Set(directories)].map(loadDirectoryApps),
	);
	const byBinary = new Map<string, DesktopApp>();
	const appsKnownByName = appsPerDirectory
		.flat()
		.filter((app) => app.launcherPath === null);
	for (const app of appsKnownByName) {
		// Earlier dirs win: a user's own .desktop overrides the system one.
		const existing = byBinary.get(app.binary);
		if (!existing || namesProgramBetter(app, existing)) {
			byBinary.set(app.binary, app);
		}
	}
	return byBinary;
}

// These launch through a wrapper script named differently from the process that
// ends up running, so the launcher's name never shows up in /proc. The first
// launcher listed for a process names it: the browser's own desktop entry uses
// the -stable launcher, while web apps installed from it use the unsuffixed one.
const PROCESS_NAME_BY_LAUNCHER = new Map([
	["google-chrome-stable", "chrome"],
	["google-chrome", "chrome"],
	["google-chrome-beta", "chrome"],
	["google-chrome-unstable", "chrome"],
	["chromium-browser", "chromium"],
	["microsoft-edge-stable", "msedge"],
	["microsoft-edge", "msedge"],
	["brave-browser-stable", "brave"],
	["brave-browser", "brave"],
]);

export function withProcessNames(
	byBinary: Map<string, DesktopApp>,
): Map<string, DesktopApp> {
	const apps = new Map(byBinary);
	for (const [launcher, processName] of PROCESS_NAME_BY_LAUNCHER) {
		const app = byBinary.get(launcher);
		if (app && !apps.has(processName)) apps.set(processName, app);
	}
	return apps;
}

/** Flatpak app id → app, for every installed Flatpak that exports an entry. */
export async function loadFlatpakApps(
	directories = desktopDirs(),
): Promise<Map<string, DesktopApp>> {
	const appsPerDirectory = await Promise.all(
		[...new Set(directories)].map(loadDirectoryApps),
	);
	const byFlatpakId = new Map<string, DesktopApp>();
	for (const app of appsPerDirectory.flat()) {
		if (app.flatpakId && !byFlatpakId.has(app.flatpakId)) {
			byFlatpakId.set(app.flatpakId, app);
		}
	}
	return byFlatpakId;
}

/** Launcher path → app, for entries that start a generic script. */
export async function loadLauncherApps(
	directories = desktopDirs(),
): Promise<Map<string, DesktopApp>> {
	const appsPerDirectory = await Promise.all(
		[...new Set(directories)].map(loadDirectoryApps),
	);
	const byLauncherPath = new Map<string, DesktopApp>();
	for (const app of appsPerDirectory.flat()) {
		if (app.launcherPath && !byLauncherPath.has(app.launcherPath)) {
			byLauncherPath.set(app.launcherPath, app);
		}
	}
	return byLauncherPath;
}
