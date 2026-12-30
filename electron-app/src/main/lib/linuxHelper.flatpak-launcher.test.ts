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
const lutrisInfo = "[Application]\nname=net.lutris.Lutris\n";

// Lutris from Flathub, started from a terminal, running a game through Wine
// inside its sandbox. The game plays through PulseAudio.
const processes: Record<number, FakeProcess> = {
	[TERMINAL_PID]: { exe: "/usr/bin/aardterm", comm: "aardterm", ppid: 1974 },
	5000: { exe: "/usr/bin/bwrap", comm: "bwrap", ppid: TERMINAL_PID },
	5001: {
		exe: "/usr/bin/bwrap",
		comm: "bwrap",
		ppid: 5000,
		flatpakInfo: lutrisInfo,
	},
	5003: {
		exe: "/usr/bin/python3.12",
		comm: "lutris",
		ppid: 5001,
		flatpakInfo: lutrisInfo,
	},
	5040: {
		exe: "/app/lib/wine/x86_64-unix/wine64-preloader",
		comm: "witcher3.exe",
		ppid: 5003,
		flatpakInfo: lutrisInfo,
	},
};

const entries = {
	"aardterm.desktop": "Name=Aardvark Term\nExec=aardterm",
	"net.lutris.Lutris.desktop":
		"Name=Lutris\nExec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=lutris --file-forwarding net.lutris.Lutris @@u %U @@\nX-Flatpak=net.lutris.Lutris",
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
	dataDir = await fsp.mkdtemp(path.join(tmpdir(), "flatpak-launcher-"));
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

// As pw-dump shows a PulseAudio client in a Flatpak: the pid it reports is
// from inside the sandbox's pid namespace, where it is a small number, and the
// connection's pid is pipewire-pulse's own. pipewire-pulse names the sandbox.
const sandboxedClient = {
	"application.name": "witcher3.exe",
	"application.process.id": 3,
	"application.process.binary": "wine64-preloader",
	"pipewire.sec.pid": 2222,
	"pipewire.client.access": "flatpak",
	"pipewire.access.portal.app_id": "net.lutris.Lutris",
};
const gameStream = pipewire.parseAppStreams([
	{
		id: 80,
		type: "PipeWire:Interface:Client",
		info: { props: sandboxedClient },
	},
	{
		id: 81,
		type: "PipeWire:Interface:Node",
		info: {
			props: {
				...sandboxedClient,
				"media.class": "Stream/Output/Audio",
				"media.name": "audio stream",
				"object.serial": 61,
				"client.id": 80,
			},
		},
	},
])[0];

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

it("shares the games a Flatpak launcher runs from the launcher's row", async () => {
	expect(await recordedFrom("Lutris", gameStream)).toEqual([61]);
});

it("doesn't share them from the terminal that started the launcher", async () => {
	expect(await recordedFrom("Aardvark Term", gameStream)).toEqual([]);
});
