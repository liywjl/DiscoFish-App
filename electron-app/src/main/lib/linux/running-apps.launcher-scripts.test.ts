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
	commandLine: string[];
	cwd: string;
	openFiles?: string[];
};

const celeste = "/home/u/GOG Games/Celeste";
const stardew = "/home/u/GOG Games/Stardew Valley";

// As GOG's installers write them: each game runs its own start.sh.
const gogEntries = {
	"gog_com-Celeste_1.desktop": `[Desktop Entry]\nEncoding=UTF-8\nValue=1.0\nType=Application\nName=Celeste\nExec="${celeste}/start.sh" ""\nPath=${celeste}\n`,
	"gog_com-Stardew_Valley_1.desktop": `[Desktop Entry]\nEncoding=UTF-8\nValue=1.0\nType=Application\nName=Stardew Valley\nExec="${stardew}/start.sh" ""\nPath=${stardew}\n`,
	"hollow.desktop":
		"[Desktop Entry]\nType=Application\nName=Hollow Knight\nExec=./start.sh\nPath=/home/u/Games/Hollow Knight\n",
	"tonestudio.desktop":
		"[Desktop Entry]\nType=Application\nName=Tone Studio\nExec=tonestudio %U\n",
};

// A game's start.sh changes into its game folder and runs the game. Bash keeps
// the script open on fd 255.
function gameStartedBy(folder: string, scriptWord: string, pid: number) {
	return {
		[pid]: {
			exe: "/usr/bin/bash",
			comm: "start.sh",
			ppid: 2870,
			commandLine: ["/bin/bash", scriptWord, ""],
			cwd: `${folder}/game`,
			openFiles: ["/dev/null", `${folder}/start.sh`],
		},
		[pid + 1]: {
			exe: `${folder}/game/Game.x86_64`,
			comm: "Game.x86_64",
			ppid: pid,
			commandLine: ["./Game.x86_64"],
			cwd: `${folder}/game`,
		},
	};
}

// Someone's own server script, run from a terminal in its folder.
const serverScript: Record<number, FakeProcess> = {
	7000: {
		exe: "/usr/bin/bash",
		comm: "start.sh",
		ppid: 1974,
		commandLine: ["/bin/bash", "./start.sh"],
		cwd: "/home/u/mc-server",
		openFiles: ["/home/u/mc-server/start.sh"],
	},
};

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

function fakeProc(processes: Record<number, FakeProcess>) {
	const processFile = (file: string) => {
		const [, pid, name] = file.match(/^\/proc\/(\d+)\/(.+)$/) ?? [];
		return { process: processes[Number(pid)], name, pid };
	};
	const { readdir, readFile, readlink } = fsp;
	vi.spyOn(fsp, "readdir").mockImplementation(((
		dir: string,
		...rest: never[]
	) => {
		if (dir === "/proc") return Promise.resolve(Object.keys(processes));
		const { process, name } = processFile(String(dir));
		if (name === "fd") {
			return Promise.resolve(Object.keys(process?.openFiles ?? []));
		}
		return readdir(dir, ...rest);
	}) as typeof fsp.readdir);
	vi.spyOn(fsp, "readFile").mockImplementation(((
		file: string,
		...rest: never[]
	) => {
		if (!String(file).startsWith("/proc/")) return readFile(file, ...rest);
		const { process, name, pid } = processFile(String(file));
		const text =
			process &&
			{
				comm: `${process.comm}\n`,
				stat: `${pid} (${process.comm}) S ${process.ppid} 1 1`,
				cmdline: `${process.commandLine.join("\0")}\0`,
			}[name];
		return text === undefined
			? Promise.reject(new Error("ENOENT"))
			: Promise.resolve(text);
	}) as typeof fsp.readFile);
	vi.spyOn(fsp, "readlink").mockImplementation(((file: string) => {
		const { process, name } = processFile(String(file));
		const fd = name?.match(/^fd\/(\d+)$/)?.[1];
		const links: Record<string, string | undefined> = {
			exe: process?.exe,
			cwd: process?.cwd,
		};
		const target =
			fd === undefined ? links[name] : process?.openFiles?.[Number(fd)];
		return target ? Promise.resolve(target) : readlink(file);
	}) as typeof fsp.readlink);
}

async function gameRows(processes: Record<number, FakeProcess>) {
	const dataDir = await fsp.mkdtemp(path.join(tmpdir(), "gog-apps-"));
	try {
		await fsp.mkdir(path.join(dataDir, "applications"));
		for (const [file, text] of Object.entries(gogEntries)) {
			await fsp.writeFile(path.join(dataDir, "applications", file), text);
		}
		vi.stubEnv("XDG_DATA_DIRS", dataDir);
		fakeProc(processes);
		const apps = await listRunningApps();
		const games = ["Celeste", "Stardew Valley", "Hollow Knight", "Tone Studio"];
		return apps
			.filter((app) => games.includes(app.name))
			.map(({ name, pid }) => ({ name, pid }));
	} finally {
		vi.restoreAllMocks();
		await fsp.rm(dataDir, { recursive: true, force: true });
	}
}

it("lists a game started from the menu under its own name", async () => {
	const rows = await gameRows(
		gameStartedBy(stardew, `${stardew}/start.sh`, 5000),
	);

	expect(rows).toEqual([{ name: "Stardew Valley", pid: 5000 }]);
});

it("lists a game whose start.sh was run in its own folder", async () => {
	const rows = await gameRows({
		...gameStartedBy(celeste, "./start.sh", 5000),
		...gameStartedBy("/home/u/Games/Hollow Knight", "./start.sh", 6000),
	});

	expect(rows).toEqual([
		{ name: "Celeste", pid: 5000 },
		{ name: "Hollow Knight", pid: 6000 },
	]);
});

it("doesn't take a start.sh from anywhere else for a game", async () => {
	expect(await gameRows(serverScript)).toEqual([]);
});

it("lists a program started through a link named AppRun under its own name", async () => {
	// linuxdeploy makes an AppImage's AppRun a link to the program, so the
	// program's process name is AppRun while its executable names it.
	const rows = await gameRows({
		8000: {
			exe: "/opt/tonestudio/usr/bin/tonestudio",
			comm: "AppRun",
			ppid: 1974,
			commandLine: ["/tmp/.mount_ToneSt/AppRun"],
			cwd: "/home/u",
		},
	});

	expect(rows).toEqual([{ name: "Tone Studio", pid: 8000 }]);
});
