import fsp from "node:fs/promises";
import path from "node:path";

const MAX_ANCESTOR_DEPTH = 24;

export function readProc(pid: number, file: string): Promise<string | null> {
	return fsp.readFile(`/proc/${pid}/${file}`, "utf8").catch(() => null);
}

export function readExe(pid: number): Promise<string | null> {
	return fsp.readlink(`/proc/${pid}/exe`).catch(() => null);
}

// An app updated while running keeps going from a binary that's now gone.
export function executableName(exe: string): string {
	return path
		.basename(exe)
		.replace(/ \(deleted\)$/, "")
		.toLowerCase();
}

export function exeBasename(pid: number): Promise<string | null> {
	return readExe(pid).then((exe) => exe && executableName(exe));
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

const REAL_UID = /^Uid:\s+(\d+)/m;

// Another user logged in on the same machine runs apps whose audio is in their
// own session, so their processes can't be this user's apps.
async function isAnotherUsersProcess(pid: number): Promise<boolean> {
	const realUid = (await readProc(pid, "status"))?.match(REAL_UID)?.[1];
	return realUid !== undefined && Number(realUid) !== process.getuid?.();
}

export async function listPids(): Promise<number[]> {
	const entries = await fsp.readdir("/proc").catch((): string[] => []);
	const pids = entries
		.map(Number)
		.filter((pid) => Number.isInteger(pid) && pid > 0);
	const isOthers = await Promise.all(pids.map(isAnotherUsersProcess));
	return pids.filter((_, index) => !isOthers[index]);
}
