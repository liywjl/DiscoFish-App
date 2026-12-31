// @vitest-environment node
import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { listRunningApps } from "./running-apps";

type FakeProcess = {
	exe: string;
	comm: string;
	ppid: number;
	flatpakInfo?: string;
};

const sandboxInfo =
	"[Application]\nname=io.example.Tube\nruntime=runtime/org.gnome.Platform/x86_64/50\n\n[Instance]\ninstance-id=1077948398\n";

// As FreeTube's run.sh does, the Flatpak's command execs the real program, so
// no process in the sandbox carries the command's name. flatpak's bwrap runs as
// the sandbox's first process, the parent of everything the app starts. The
// app's D-Bus proxy runs first, in a sandbox of its own that starts nothing.
const tubeSandbox: Record<number, FakeProcess> = {
	4990: { exe: "/usr/bin/bwrap", comm: "bwrap", ppid: 1974 },
	4991: {
		exe: "/usr/bin/xdg-dbus-proxy",
		comm: "xdg-dbus-proxy",
		ppid: 4990,
		flatpakInfo: sandboxInfo,
	},
	5000: { exe: "/usr/bin/bwrap", comm: "bwrap", ppid: 2870 },
	5001: {
		exe: "/usr/bin/bwrap",
		comm: "bwrap",
		ppid: 5000,
		flatpakInfo: sandboxInfo,
	},
	5003: {
		exe: "/app/freetube/freetube",
		comm: "freetube",
		ppid: 5001,
		flatpakInfo: sandboxInfo,
	},
};

// Any other script with that name, such as a game's launcher started from a terminal.
const unrelatedScript: Record<number, FakeProcess> = {
	6000: { exe: "/usr/bin/bash", comm: "run.sh", ppid: 1974 },
};

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

function fakeProc(processes: Record<number, FakeProcess>) {
	const procFile = (file: string): string | undefined => {
		const [, pid, name] = file.match(/^\/proc\/(\d+)\/(.+)$/) ?? [];
		const process = processes[Number(pid)];
		if (!process) return undefined;
		if (name === "comm") return `${process.comm}\n`;
		if (name === "stat")
			return `${pid} (${process.comm}) S ${process.ppid} 1 1`;
		if (name === "root/.flatpak-info") return process.flatpakInfo;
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
		return process ? Promise.resolve(process.exe) : readlink(file);
	}) as typeof fsp.readlink);
}

async function runningTube(processes: Record<number, FakeProcess>) {
	const dataDir = await fsp.mkdtemp(path.join(tmpdir(), "flatpak-apps-"));
	try {
		await fsp.mkdir(path.join(dataDir, "applications"));
		await fsp.writeFile(
			path.join(dataDir, "applications", "io.example.Tube.desktop"),
			"[Desktop Entry]\nType=Application\nName=Example Tube\nExec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=run.sh --file-forwarding io.example.Tube @@u %U @@\nX-Flatpak=io.example.Tube\n",
		);
		vi.stubEnv("XDG_DATA_DIRS", dataDir);
		fakeProc(processes);
		const apps = await listRunningApps();
		return apps.filter((app) => app.name === "Example Tube");
	} finally {
		vi.restoreAllMocks();
		await fsp.rm(dataDir, { recursive: true, force: true });
	}
}

it("lists a Flatpak app whose command hands over to another program, under its sandbox", async () => {
	expect(await runningTube(tubeSandbox)).toEqual([
		expect.objectContaining({ pid: 5001 }),
	]);
});

it("doesn't take another program with the Flatpak command's name for the app", async () => {
	expect(await runningTube(unrelatedScript)).toEqual([]);
	expect(await runningTube({ ...tubeSandbox, ...unrelatedScript })).toEqual([
		expect.objectContaining({ pid: 5001 }),
	]);
});
// Flatpak puts its exports ahead of the system's in XDG_DATA_DIRS, so the
// Flatpak's entry is read first when an app is installed both ways.
it("lists the app's ordinary install when it is also installed as a Flatpak", async () => {
	const root = await fsp.mkdtemp(path.join(tmpdir(), "flatpak-and-native-"));
	const flatpakExports = path.join(root, "flatpak/exports/share");
	const system = path.join(root, "usr/share");
	try {
		await fsp.mkdir(path.join(flatpakExports, "applications"), {
			recursive: true,
		});
		await fsp.mkdir(path.join(system, "applications"), { recursive: true });
		await fsp.writeFile(
			path.join(flatpakExports, "applications", "io.example.Tunesmith.desktop"),
			"[Desktop Entry]\nType=Application\nName=Tunesmith\nExec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=tunesmith --file-forwarding io.example.Tunesmith @@u %U @@\nX-Flatpak=io.example.Tunesmith\n",
		);
		await fsp.writeFile(
			path.join(system, "applications", "tunesmith.desktop"),
			"[Desktop Entry]\nType=Application\nName=Tunesmith\nExec=/usr/bin/tunesmith --started-from-file %U\n",
		);
		vi.stubEnv("XDG_DATA_DIRS", `${flatpakExports}:${system}`);
		fakeProc({
			7000: { exe: "/usr/bin/tunesmith", comm: "tunesmith", ppid: 1974 },
		});
		const apps = await listRunningApps();
		expect(apps.filter((app) => app.name === "Tunesmith")).toEqual([
			expect.objectContaining({ pid: 7000 }),
		]);
	} finally {
		vi.restoreAllMocks();
		await fsp.rm(root, { recursive: true, force: true });
	}
});
