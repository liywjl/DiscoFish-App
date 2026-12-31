import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listRunningApps } from "./running-apps";

type FakeProcess = { comm: string; ppid: number; uid: number; exe?: string };

const me = process.getuid?.() ?? 1000;
const anotherUser = me + 1;

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

// Another user's processes are listed in /proc, but only their name, parent and
// owner can be read: their executable is hidden.
function fakeProc(processes: Record<number, FakeProcess>) {
	const procFile = (file: string): string | undefined => {
		const [, pid, name] = file.match(/^\/proc\/(\d+)\/(.+)$/) ?? [];
		const process = processes[Number(pid)];
		if (!process) return undefined;
		if (name === "comm") return `${process.comm}\n`;
		if (name === "stat")
			return `${pid} (${process.comm}) S ${process.ppid} 1 1`;
		if (name === "status")
			return `Name:\t${process.comm}\nUid:\t${process.uid}\t${process.uid}\t${process.uid}\t${process.uid}\n`;
		return undefined;
	};
	const { readdir, readFile, readlink } = fsp;
	vi.spyOn(fsp, "readdir").mockImplementation(((
		dir: string,
		...rest: never[]
	) =>
		dir === "/proc"
			? Promise.resolve(Object.keys(processes))
			: readdir(dir, ...rest)) as typeof fsp.readdir);
	vi.spyOn(fsp, "readFile").mockImplementation(((
		file: string,
		...rest: never[]
	) => {
		if (!String(file).startsWith("/proc/")) return readFile(file, ...rest);
		const text = procFile(String(file));
		return text === undefined
			? Promise.reject(new Error("ENOENT"))
			: Promise.resolve(text);
	}) as typeof fsp.readFile);
	vi.spyOn(fsp, "readlink").mockImplementation(((file: string) => {
		const pid = Number(String(file).match(/^\/proc\/(\d+)\/exe$/)?.[1]);
		const process = processes[pid];
		if (!process) return readlink(file);
		return process.exe
			? Promise.resolve(process.exe)
			: Promise.reject(new Error("EACCES"));
	}) as typeof fsp.readlink);
}

async function runningApps(processes: Record<number, FakeProcess>) {
	const dataDir = await fsp.mkdtemp(path.join(tmpdir(), "other-users-apps-"));
	try {
		await fsp.mkdir(path.join(dataDir, "applications"));
		await fsp.writeFile(
			path.join(dataDir, "applications", "gamehubx.desktop"),
			"[Desktop Entry]\nType=Application\nName=Game Hub X\nExec=/usr/games/gamehubx %U\n",
		);
		vi.stubEnv("HOME", dataDir);
		vi.stubEnv("XDG_DATA_HOME", dataDir);
		vi.stubEnv("XDG_DATA_DIRS", dataDir);
		fakeProc(processes);
		return await listRunningApps();
	} finally {
		await fsp.rm(dataDir, { recursive: true, force: true });
	}
}

describe("listRunningApps with another user logged in", () => {
	it("lists this user's copy of an app that another user started first", async () => {
		const apps = await runningApps({
			900: { comm: "gamehubx", ppid: 800, uid: anotherUser },
			2000: {
				comm: "gamehubx",
				ppid: 1900,
				uid: me,
				exe: "/usr/games/gamehubx",
			},
		});
		expect(apps.map(({ name, pid }) => ({ name, pid }))).toEqual([
			{ name: "Game Hub X", pid: 2000 },
		]);
	});

	it("leaves out an app only another user is running", async () => {
		const apps = await runningApps({
			900: { comm: "gamehubx", ppid: 800, uid: anotherUser },
		});
		expect(apps).toEqual([]);
	});
});
