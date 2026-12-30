// @vitest-environment node
import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

type Harness = {
	listInputs(): Promise<{ id: number; appName: string }[]>;
	startCapture(id: number, name: string): Promise<void>;
	pollCaptures(): Promise<void>;
	spawnRecorder(capture: unknown, serial: number): void;
};

type FakeProcess = {
	exe: string;
	comm: string;
	ppid: number;
	cmdline?: string[];
	cwd?: string;
	flatpakInfo?: string;
};

const TERMINAL_PID = 2870;
const GAME_DIR = "/home/u/GOG Games/Celeste";
const tubeInfo = "[Application]\nname=io.example.Tube\n";

// A terminal the user started a Flatpak and a GOG game from. The Flatpak's
// command execs a program with another name, and the game's start.sh runs
// a binary with no entry of its own.
const processes: Record<number, FakeProcess> = {
	[TERMINAL_PID]: { exe: "/usr/bin/aardterm", comm: "aardterm", ppid: 1974 },
	5000: { exe: "/usr/bin/bwrap", comm: "bwrap", ppid: TERMINAL_PID },
	5001: {
		exe: "/usr/bin/bwrap",
		comm: "bwrap",
		ppid: 5000,
		flatpakInfo: tubeInfo,
	},
	5003: {
		exe: "/app/freetube/freetube",
		comm: "freetube",
		ppid: 5001,
		flatpakInfo: tubeInfo,
	},
	7000: {
		exe: "/usr/bin/bash",
		comm: "start.sh",
		ppid: TERMINAL_PID,
		cmdline: ["/bin/bash", "./start.sh"],
		cwd: GAME_DIR,
	},
	7001: {
		exe: `${GAME_DIR}/game/Celeste.bin.x86_64`,
		comm: "Celeste.bin.x86",
		ppid: 7000,
	},
};

const entries = {
	"aardterm.desktop": "Name=Aardvark Term\nExec=aardterm",
	"io.example.Tube.desktop":
		"Name=Example Tube\nExec=/usr/bin/flatpak run --command=run.sh io.example.Tube\nX-Flatpak=io.example.Tube",
	"gog_com-Celeste_1.desktop": `Name=Celeste\nExec="${GAME_DIR}/start.sh" ""\nPath=${GAME_DIR}`,
};

function procEntry(file: string) {
	const [, pid, name] = file.match(/^\/proc\/(\d+)\/(.+)$/) ?? [];
	return { process: processes[Number(pid)], name };
}

function fakeProc() {
	const { readdir, readFile, readlink } = fsp;
	vi.spyOn(fsp, "readdir").mockImplementation(((
		dir: string,
		...rest: never[]
	) => {
		if (dir === "/proc") return Promise.resolve(Object.keys(processes));
		if (String(dir).startsWith("/proc/")) return Promise.resolve([]);
		return readdir(dir, ...rest);
	}) as typeof fsp.readdir);
	vi.spyOn(fsp, "readFile").mockImplementation(((
		file: string,
		...rest: never[]
	) => {
		if (!String(file).startsWith("/proc/")) return readFile(file, ...rest);
		const { process, name } = procEntry(String(file));
		const text = {
			comm: process && `${process.comm}\n`,
			stat: process && `1 (${process.comm}) S ${process.ppid} 1 1`,
			cmdline: process?.cmdline?.join("\0"),
			"root/.flatpak-info": process?.flatpakInfo,
		}[name];
		return text === undefined
			? Promise.reject(new Error("ENOENT"))
			: Promise.resolve(text);
	}) as typeof fsp.readFile);
	vi.spyOn(fsp, "readlink").mockImplementation(((file: string) => {
		if (!String(file).startsWith("/proc/")) return readlink(file);
		const { process, name } = procEntry(String(file));
		const target = { exe: process?.exe, cwd: process?.cwd }[name];
		return target === undefined
			? Promise.reject(new Error("ENOENT"))
			: Promise.resolve(target);
	}) as typeof fsp.readlink);
}

let dataDir = "";

beforeEach(async () => {
	dataDir = await fsp.mkdtemp(path.join(tmpdir(), "launched-sandboxes-"));
	await fsp.mkdir(path.join(dataDir, "applications"));
	for (const [file, body] of Object.entries(entries)) {
		await fsp.writeFile(
			path.join(dataDir, "applications", file),
			`[Desktop Entry]\nType=Application\n${body}\n`,
		);
	}
	vi.stubEnv("XDG_DATA_DIRS", dataDir);
	vi.stubEnv("HOME", dataDir);
	fakeProc();
});

afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	await fsp.rm(dataDir, { recursive: true, force: true });
});

const flatpakStream: pipewire.AudioTarget = {
	serial: 61,
	appName: "FreeTube",
	title: "Video",
	pid: 5003,
	binary: "freetube",
};
const gameStream: pipewire.AudioTarget = {
	serial: 62,
	appName: "Celeste",
	title: "Game",
	pid: 7001,
	binary: "celeste.bin.x86_64",
};

async function recordedFrom(
	appName: string,
	stream: pipewire.AudioTarget,
): Promise<number[]> {
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: [stream],
	});
	const manager = new LinuxHelperManager({ serverPort: 1, controlToken: "t" });
	const helper = manager as unknown as Harness;
	const recorded: number[] = [];
	vi.spyOn(helper, "spawnRecorder").mockImplementation((_capture, serial) => {
		recorded.push(serial);
	});
	const row = (await helper.listInputs()).find(
		(input) => input.appName === appName && input.id < 0x80000000,
	);
	if (!row) throw new Error(`no row for ${appName}`);
	await helper.startCapture(row.id, appName);
	await helper.pollCaptures();
	manager.stop();
	// The mock recorder never attaches, so each poll starts it again.
	return [...new Set(recorded)];
}

it("doesn't share a Flatpak or a game a terminal started when the terminal is shared", async () => {
	expect(await recordedFrom("Aardvark Term", flatpakStream)).toEqual([]);
	expect(await recordedFrom("Aardvark Term", gameStream)).toEqual([]);
});

it("still shares each from its own row", async () => {
	expect(await recordedFrom("Example Tube", flatpakStream)).toEqual([61]);
	expect(await recordedFrom("Celeste", gameStream)).toEqual([62]);
});
