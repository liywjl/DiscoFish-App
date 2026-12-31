import path from "node:path";

type DesktopEntry = Record<string, string>;

/** Parses one group of a key file. Later duplicate keys are ignored, per spec. */
export function parseKeyFileGroup(text: string, group: string): DesktopEntry {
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

export function isGenericLauncher(name: string | null | undefined): boolean {
	return Boolean(name && GENERIC_LAUNCHER.test(name.toLowerCase()));
}

/**
 * The full path of a generic launcher script the entry starts, with Path=
 * anchoring a relative one: null when it can't be located, and undefined when
 * the entry starts something else.
 */
export function genericLauncherPath(
	entry: DesktopEntry,
): string | null | undefined {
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
