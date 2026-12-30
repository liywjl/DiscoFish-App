import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Enumerates running desktop applications.
 *
 * Linux has no equivalent of macOS's SCShareableContent: an app that isn't
 * playing has no presence in the audio graph at all — a running-but-silent
 * Firefox has no PipeWire client and no node. So the app list is built from
 * running processes matched against installed .desktop entries, and capture
 * attaches to the app's stream if and when it starts playing.
 */
type DesktopApp = {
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

type DesktopEntry = Record<string, string>;

/** Parses one group of a key file. Later duplicate keys are ignored, per spec. */
function parseKeyFileGroup(text: string, group: string): DesktopEntry {
	const entry: DesktopEntry = {};
	let inGroup = false;
	for (const rawLine of text.split("\n")) {
		const line = rawLine.trim();
		if (line.startsWith("[")) {
			inGroup = line === `[${group}]`;
			continue;
		}
		if (!inGroup || !line || line.startsWith("#")) continue;
		const eq = line.indexOf("=");
		if (eq === -1) continue;
		const key = line.slice(0, eq).trim();
		if (!(key in entry)) entry[key] = line.slice(eq + 1).trim();
	}
	return entry;
}

export function parseDesktopEntry(text: string): DesktopEntry {
	return parseKeyFileGroup(text, "Desktop Entry");
}

const WRAPPERS = new Set(["env", "sh", "bash", "flatpak", "snap", "sudo"]);
const SHELLS = new Set(["sh", "bash"]);
const LAUNCHERS_WITH_RUN = new Set(["flatpak", "snap"]);
const FLATPAK_COMMAND_FLAG = "--command=";

/** Splits Exec= on spaces outside quotes, and drops field codes (%U, %f). */
function execTokens(exec: string): string[] {
	const quotedOrBare = exec.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
	return quotedOrBare
		.map((token) => token.replace(/["']/g, ""))
		.filter((token) => token && !token.startsWith("%"));
}

// Launcher scripts with these names come with many games and programs, so only
// the script's full path says which app is running.
const GENERIC_LAUNCHER =
	/^(start|run|launch|launcher|play|game|apprun)(\.sh)?$/;

function isGenericLauncher(name: string | null | undefined): boolean {
	return Boolean(name && GENERIC_LAUNCHER.test(name.toLowerCase()));
}

/**
 * The full path of a generic launcher script the entry starts, with Path=
 * anchoring a relative one: null when it can't be located, and undefined when
 * the entry starts something else.
 */
function genericLauncherPath(entry: DesktopEntry): string | null | undefined {
	const program = execTokens(entry.Exec).find(
		(token) => token !== "env" && !token.includes("="),
	);
	if (!program || !isGenericLauncher(path.basename(program))) return undefined;
	if (path.isAbsolute(program)) return program;
	return entry.Path ? path.resolve(entry.Path, program) : null;
}

function isLauncherSubcommand(tokens: string[], index: number): boolean {
	const isRun = tokens[index] === "run";
	return (
		isRun && LAUNCHERS_WITH_RUN.has(path.basename(tokens[index - 1] ?? ""))
	);
}

/**
 * Strips Exec= down to the executable's basename: drops field codes (%U, %f),
 * env/wrapper prefixes, and flags. Flatpak launchers name the real command in
 * a flag, which is what the running process will be called.
 */
export function execToBinary(exec: string): string | null {
	const tokens = execTokens(exec);
	const flatpakCommand = tokens.find((t) => t.startsWith(FLATPAK_COMMAND_FLAG));
	if (flatpakCommand) {
		return path
			.basename(flatpakCommand.slice(FLATPAK_COMMAND_FLAG.length))
			.toLowerCase();
	}
	const shellFlag = tokens.indexOf("-c");
	const isShellCommand = SHELLS.has(path.basename(tokens[shellFlag - 1] ?? ""));
	if (isShellCommand && tokens[shellFlag + 1]) {
		return execToBinary(tokens[shellFlag + 1]);
	}
	for (const [index, token] of tokens.entries()) {
		// Skip `env FOO=bar`-style assignments and flags before the real binary.
		if (token.includes("=") || token.startsWith("-")) continue;
		const base = path.basename(token);
		if (!base || WRAPPERS.has(base)) continue;
		if (isLauncherSubcommand(tokens, index)) continue;
		return base.toLowerCase();
	}
	return null;
}

/**
 * True for entries a user would plausibly broadcast. NoDisplay marks desktop
 * plumbing that is hidden from menus (portals, URI handlers, Xwayland), which
 * is exactly what we want to keep out of the picker.
 */
export function isLaunchableApp(entry: DesktopEntry): boolean {
	if ((entry.Type ?? "Application") !== "Application") return false;
	if (entry.NoDisplay?.toLowerCase() === "true") return false;
	if (entry.Hidden?.toLowerCase() === "true") return false;
	if (entry.Terminal?.toLowerCase() === "true") return false;
	return Boolean(entry.Name && entry.Exec);
}

/**
 * Icon sizes to try, nearest-useful first. The picker renders at 20px, so a
 * small icon is plenty — and every icon is base64'd into the window list on each
 * poll, so preferring 64px over 512px keeps that payload sensible.
 */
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
const ICON_SIZE_PREFERENCE = [
	"64x64",
	"48x48",
	"72x72",
	"96x96",
	"128x128",
	"32x32",
	"256x256",
	"24x24",
	"16x16",
];
/** Skip anything unreasonably large rather than inline it into every poll. */
const MAX_ICON_BYTES = 256 * 1024;
const MAX_ANCESTOR_DEPTH = 24;

/** Resolved icons keyed by Icon= value; they don't change while we run. */
const iconCache = new Map<string, Promise<string | undefined>>();

type DesktopDirectory = { modifiedAt: number; apps: DesktopApp[] };
const desktopDirectoryCache = new Map<string, DesktopDirectory>();

function isPresent<T>(value: T | null | undefined): value is T {
	return value !== null && value !== undefined;
}

function exists(file: string): Promise<boolean> {
	return fsp.access(file).then(
		() => true,
		() => false,
	);
}

async function firstExisting(candidates: string[]): Promise<string | null> {
	const found = await Promise.all(candidates.map(exists));
	return candidates[found.indexOf(true)] ?? null;
}

function xdgDataDirs(): string[] {
	const dataHome = process.env.XDG_DATA_HOME ?? "";
	const userDir = path.isAbsolute(dataHome)
		? dataHome
		: path.join(os.homedir(), ".local/share");
	const dataDirs = process.env.XDG_DATA_DIRS?.split(":") ?? [];
	return [userDir, ...dataDirs.filter((dir) => path.isAbsolute(dir))];
}

function iconRoots(): string[] {
	const home = os.homedir();
	return [
		...xdgDataDirs().map((dir) => path.join(dir, "icons")),
		path.join(home, ".local/share/icons"),
		path.join(home, ".icons"),
		"/usr/share/icons",
		"/usr/local/share/icons",
		"/var/lib/flatpak/exports/share/icons",
		path.join(home, ".local/share/flatpak/exports/share/icons"),
		"/var/lib/snapd/desktop/icons",
		"/usr/share/pixmaps",
	];
}

async function iconCandidatesIn(root: string, name: string): Promise<string[]> {
	// Flat directories like /usr/share/pixmaps have no theme/size nesting.
	const flat = path.join(root, `${name}.png`);
	const themes = await fsp.readdir(root).catch((): string[] => []);
	const themed = themes.flatMap((theme) =>
		ICON_SIZE_PREFERENCE.map((size) =>
			path.join(root, theme, size, "apps", `${name}.png`),
		),
	);
	return [flat, ...themed];
}

/**
 * Finds a PNG for an Icon= value.
 *
 * Only PNG: the renderer hardcodes a `data:image/png;base64,` prefix, so an SVG
 * would need rasterizing — apps that ship SVG only just keep the default glyph.
 */
export async function findIconFile(icon: string): Promise<string | null> {
	// Icon= is allowed to be an absolute path, which is what snaps tend to use.
	if (icon.startsWith("/")) {
		return icon.endsWith(".png") && (await exists(icon)) ? icon : null;
	}

	const name = icon.replace(/\.(png|svg|xpm)$/, "");
	const candidatesPerRoot = await Promise.all(
		iconRoots().map((root) => iconCandidatesIn(root, name)),
	);
	return firstExisting(candidatesPerRoot.flat());
}

async function readIcon(icon: string): Promise<string | undefined> {
	const file = await findIconFile(icon);
	if (!file) return undefined;
	try {
		const { size } = await fsp.stat(file);
		if (size > MAX_ICON_BYTES) return undefined;
		return (await fsp.readFile(file)).toString("base64");
	} catch {
		return undefined;
	}
}

function loadIcon(icon: string | null): Promise<string | undefined> {
	if (!icon) return Promise.resolve(undefined);
	let cached = iconCache.get(icon);
	if (!cached) {
		cached = readIcon(icon);
		iconCache.set(icon, cached);
	}
	return cached;
}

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
async function loadFlatpakApps(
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
async function loadLauncherApps(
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

function readProc(pid: number, file: string): Promise<string | null> {
	return fsp.readFile(`/proc/${pid}/${file}`, "utf8").catch(() => null);
}

function readExe(pid: number): Promise<string | null> {
	return fsp.readlink(`/proc/${pid}/exe`).catch(() => null);
}

// An app updated while running keeps going from a binary that's now gone.
function executableName(exe: string): string {
	return path
		.basename(exe)
		.replace(/ \(deleted\)$/, "")
		.toLowerCase();
}

function exeBasename(pid: number): Promise<string | null> {
	return readExe(pid).then((exe) => exe && executableName(exe));
}

/** Mount point → image file name, for each AppImage mounted by its runtime. */
type AppImageMounts = Map<string, string>;

const APPIMAGE_MOUNT_PREFIX = ".mount_";
const FUSE_TYPE_PREFIX = "fuse.";

/** mountinfo escapes spaces and other separators as octal. */
function unescapeMountField(field: string): string {
	return field.replace(/\\([0-7]{3})/g, (_, octal) =>
		String.fromCharCode(Number.parseInt(octal, 8)),
	);
}

// An AppImage's runtime mounts it at a `.mount_` directory, with the image's
// file name as the FUSE type, and forks the server that keeps it mounted. The
// app runs from the mount, so the server is no ancestor of the app's audio.
async function loadAppImageMounts(): Promise<AppImageMounts> {
	const mountinfo = await fsp
		.readFile("/proc/self/mountinfo", "utf8")
		.catch(() => "");
	const mounts: AppImageMounts = new Map();
	for (const line of mountinfo.split("\n")) {
		const [mountFields, fsFields] = line.split(" - ");
		const mountPoint = unescapeMountField(mountFields.split(" ")[4] ?? "");
		const fsType = unescapeMountField(fsFields?.split(" ")[0] ?? "");
		const isAppImage =
			path.basename(mountPoint).startsWith(APPIMAGE_MOUNT_PREFIX) &&
			fsType.startsWith(FUSE_TYPE_PREFIX);
		if (!isAppImage) continue;
		mounts.set(mountPoint, fsType.slice(FUSE_TYPE_PREFIX.length).toLowerCase());
	}
	return mounts;
}

function imageRunningFrom(
	exe: string,
	appImageMounts: AppImageMounts,
): string | null {
	for (const [mountPoint, image] of appImageMounts) {
		if (exe.startsWith(`${mountPoint}/`)) return image;
	}
	return null;
}

/** Parent pid from /proc/<pid>/stat, tolerating spaces in the comm field. */
export function parsePpid(stat: string): number | null {
	const close = stat.lastIndexOf(")");
	if (close === -1) return null;
	const fields = stat.slice(close + 2).split(" ");
	const ppid = Number(fields[1]);
	return Number.isInteger(ppid) ? ppid : null;
}

async function readParentPid(pid: number): Promise<number | null> {
	const stat = await readProc(pid, "stat");
	return stat ? parsePpid(stat) : null;
}

type ParentLookup = (pid: number) => Promise<number | null>;

export function createParentLookup(
	readParent: ParentLookup = readParentPid,
): ParentLookup {
	const parents = new Map<number, Promise<number | null>>();
	return (pid) => {
		let parent = parents.get(pid);
		if (!parent) {
			parent = readParent(pid);
			parents.set(pid, parent);
		}
		return parent;
	};
}

async function ancestorChain(
	pid: number,
	parentOf: ParentLookup,
	limit: number,
): Promise<number[]> {
	const chain = [pid];
	while (chain.length < limit) {
		const current = chain[chain.length - 1];
		const parent = await parentOf(current);
		if (parent === null || parent <= 1 || parent === current) break;
		chain.push(parent);
	}
	return chain;
}

type BinaryLookup = (pid: number) => Promise<string | null>;

/** Whether a process running this binary is another app, which owns what it starts. */
type IsOtherApp = (binary: string) => boolean;

export type IsDescendant = (
	pid: number,
	ancestor: number,
	isOtherApp?: IsOtherApp,
) => boolean;

/**
 * Whether `ancestor` started `pid`, directly or through other processes. With
 * `isOtherApp`, a process started by another app on the way belongs to that
 * app: a game Steam started is Steam's, even when a chat app started Steam.
 */
export async function loadAncestry(
	pids: Iterable<number>,
	parentOf: ParentLookup = createParentLookup(),
	limit = MAX_ANCESTOR_DEPTH,
	binaryOf: BinaryLookup = exeBasename,
): Promise<IsDescendant> {
	const uniquePids = [...new Set(pids)];
	const chains = await Promise.all(
		uniquePids.map((pid) => ancestorChain(pid, parentOf, limit)),
	);
	const chainByPid = new Map(uniquePids.map((pid, i) => [pid, chains[i]]));
	const chainPids = [...new Set(chains.flat())];
	const chainBinaries = await Promise.all(chainPids.map(binaryOf));
	const binaryByPid = new Map(
		chainPids.map((pid, i) => [pid, chainBinaries[i]]),
	);

	return (pid, ancestor, isOtherApp = () => false) => {
		const chain = chainByPid.get(pid);
		if (!chain) return pid === ancestor;
		const ancestorIndex = chain.indexOf(ancestor);
		if (ancestorIndex === -1) return false;
		const startedOnTheWay = chain.slice(0, ancestorIndex);
		return !startedOnTheWay.some((between) => {
			const binary = binaryByPid.get(between);
			return Boolean(binary && isOtherApp(binary));
		});
	};
}

type AppProcess = { pid: number; binary: string; app: DesktopApp };

const DBUS_PROXY = "xdg-dbus-proxy";

/** The app id of the Flatpak sandbox a process runs in, if any. */
async function readFlatpakId(pid: number): Promise<string | null> {
	const info = await readProc(pid, "root/.flatpak-info");
	if (info === null) return null;
	return parseKeyFileGroup(info, "Application").name || null;
}

const REAL_UID = /^Uid:\s+(\d+)/m;

// Another user logged in on the same machine runs apps whose audio is in their
// own session, so their processes can't be this user's apps.
async function isAnotherUsersProcess(pid: number): Promise<boolean> {
	const realUid = (await readProc(pid, "status"))?.match(REAL_UID)?.[1];
	return realUid !== undefined && Number(realUid) !== process.getuid?.();
}

async function listPids(): Promise<number[]> {
	const entries = await fsp.readdir("/proc").catch((): string[] => []);
	const pids = entries
		.map(Number)
		.filter((pid) => Number.isInteger(pid) && pid > 0);
	const isOthers = await Promise.all(pids.map(isAnotherUsersProcess));
	return pids.filter((_, index) => !isOthers[index]);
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
	byBinary: Map<string, DesktopApp>,
	appImageMounts: AppImageMounts,
	byFlatpakId: Map<string, DesktopApp>,
	byLauncherPath: Map<string, DesktopApp>,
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

type IdentifyApp = (pid: number) => Promise<AppProcess | null>;

async function loadAppIdentifier(): Promise<IdentifyApp> {
	const [desktopApps, byLauncherPath, appImageMounts, byFlatpakId] =
		await Promise.all([
			loadDesktopApps(),
			loadLauncherApps(),
			loadAppImageMounts(),
			loadFlatpakApps(),
		]);
	const byBinary = withProcessNames(desktopApps);
	return (pid) =>
		identifyAppProcess(
			pid,
			byBinary,
			appImageMounts,
			byFlatpakId,
			byLauncherPath,
		);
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
	let identifier: Promise<IdentifyApp> | undefined;
	const appBinaries = new Set<string>();
	return {
		binaryOf: async (pid) => {
			identifier ??= loadAppIdentifier();
			const identified = await (await identifier)(pid);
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
	const [desktopApps, byLauncherPath] = await Promise.all([
		loadDesktopApps(),
		loadLauncherApps(),
	]);
	const byBinary = withProcessNames(desktopApps);
	if (byBinary.size === 0 && byLauncherPath.size === 0) return [];

	const [pids, appImageMounts, byFlatpakId] = await Promise.all([
		listPids(),
		loadAppImageMounts(),
		loadFlatpakApps(),
	]);
	const appProcesses = (
		await Promise.all(
			pids.map((pid) =>
				identifyAppProcess(
					pid,
					byBinary,
					appImageMounts,
					byFlatpakId,
					byLauncherPath,
				),
			),
		)
	).filter(isPresent);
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
