// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

type InputRow = { id: number; appName: string; title: string };
type Harness = {
	listInputs(): Promise<InputRow[]>;
	startCapture(id: number, name: string): Promise<void>;
	pollCaptures(): Promise<void>;
	spawnRecorder(capture: unknown, serial: number): void;
};

// A chat app opened two songs with xdg-open, which on a generic desktop (sway,
// Hyprland, COSMIC) runs the player as the chat app's child.
const CHAT_PID = 100;
const PLAYER_PIDS = [300, 301];

const chat = { name: "Aardvark Chat", binary: "aardchat", pid: CHAT_PID };
const player = { name: "Zebra Player", binary: "zebra", pid: PLAYER_PIDS[0] };

function song(
	serial: number,
	title: string,
	pid: number,
): pipewire.AudioTarget {
	return { serial, appName: "Zebra Player", title, pid, binary: "zebra" };
}

function desktopOf(app: { name: string; binary: string }) {
	return { name: app.name, binary: app.binary, icon: null };
}

function launchedByChat() {
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([chat, player]);
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(
		new Map([chat, player].map((app) => [app.binary, desktopOf(app)])),
	);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(
		(pid, ancestor) =>
			PLAYER_PIDS.includes(pid) && (ancestor === CHAT_PID || ancestor === pid),
	);
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: [song(45, "Song A", 300), song(46, "Song B", 301)],
	});
	const manager = new LinuxHelperManager({ serverPort: 1, controlToken: "t" });
	return { manager, helper: manager as unknown as Harness };
}

afterEach(() => {
	vi.restoreAllMocks();
});

it("lists a player's songs under the player, not the app that launched it", async () => {
	const { helper } = launchedByChat();

	const rows = await helper.listInputs();

	expect(rows.map((row) => `${row.appName} - ${row.title}`)).toEqual(
		expect.arrayContaining(["Zebra Player - Song A", "Zebra Player - Song B"]),
	);
});

it("doesn't share a player's songs when the app that launched it is shared", async () => {
	const { manager, helper } = launchedByChat();
	const recorded: number[] = [];
	vi.spyOn(helper, "spawnRecorder").mockImplementation((_capture, serial) => {
		recorded.push(serial);
	});

	await helper.startCapture(CHAT_PID, "Aardvark Chat");
	await helper.pollCaptures();
	manager.stop();

	expect(recorded).toEqual([]);
});

it("still shares a game Steam launched, which has no desktop entry of its own", async () => {
	const steam = { name: "Steam", binary: "steam", pid: 500 };
	const terminal = { name: "st", binary: "st", pid: 600 };
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([steam, terminal]);
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(
		new Map([steam, terminal].map((app) => [app.binary, desktopOf(app)])),
	);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(
		(pid, ancestor) => pid === 501 && ancestor === steam.pid,
	);
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: [
			{
				serial: 47,
				appName: "Stardew Valley",
				title: "Music",
				pid: 501,
				binary: "stardew",
			},
		],
	});
	const manager = new LinuxHelperManager({ serverPort: 1, controlToken: "t" });
	const helper = manager as unknown as Harness;
	const recorded: number[] = [];
	vi.spyOn(helper, "spawnRecorder").mockImplementation((_capture, serial) => {
		recorded.push(serial);
	});

	await helper.startCapture(steam.pid, "Steam");
	manager.stop();

	expect(recorded).toEqual([47]);
});

async function sharedAppRecords(
	app: { name: string; binary: string; pid: number },
	stream: pipewire.AudioTarget,
	installed: { name: string; binary: string }[],
) {
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([app]);
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(
		new Map(
			[app, ...installed].map((entry) => [entry.binary, desktopOf(entry)]),
		),
	);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(
		(pid, ancestor) => pid === stream.pid && ancestor === app.pid,
	);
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
	await helper.startCapture(app.pid, app.name);
	manager.stop();
	return recorded;
}

it("still shares an Electron app run by a shared runtime, whose stream says Chromium", async () => {
	const recorded = await sharedAppRecords(
		{ name: "Notes", binary: "notes", pid: 700 },
		{
			serial: 48,
			appName: "Chromium",
			title: "Playback",
			pid: 701,
			binary: "electron",
		},
		[
			{ name: "Chromium", binary: "chromium" },
			{ name: "Electron", binary: "electron" },
		],
	);

	expect(recorded).toEqual([48]);
});

it("still shares a Python app its own script started, with Python installed as an app", async () => {
	const recorded = await sharedAppRecords(
		{ name: "Music Tagger", binary: "tagger", pid: 800 },
		{
			serial: 49,
			appName: "python3.14",
			title: "Preview",
			pid: 801,
			binary: "python3.14",
		},
		[{ name: "Python (v3.14)", binary: "python3.14" }],
	);

	expect(recorded).toEqual([49]);
});

it("doesn't share a game started by an app that the shared app opened", async () => {
	// The chat app opened a steam:// link, which started Steam as its child, and
	// Steam started a game with no desktop entry of its own.
	const steam = { name: "Steam", binary: "steam", pid: 400 };
	const parents = new Map([
		[401, 400],
		[400, 150],
		[150, CHAT_PID],
	]);
	const binaries = new Map([
		[401, "stardew"],
		[400, "steam"],
		[150, "dash"],
		[CHAT_PID, "aardchat"],
	]);
	const { loadAncestry } = linuxApps;
	vi.spyOn(linuxApps, "loadAncestry").mockImplementation((pids) =>
		loadAncestry(
			pids,
			async (pid) => parents.get(pid) ?? null,
			undefined,
			async (pid) => binaries.get(pid) ?? null,
		),
	);
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([chat, steam]);
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(
		new Map([chat, steam].map((app) => [app.binary, desktopOf(app)])),
	);
	const game = {
		serial: 50,
		appName: "Stardew Valley",
		title: "Music",
		pid: 401,
		binary: "stardew",
	};
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: [game],
	});
	const manager = new LinuxHelperManager({ serverPort: 1, controlToken: "t" });
	const helper = manager as unknown as Harness;
	const recorded: number[] = [];
	vi.spyOn(helper, "spawnRecorder").mockImplementation((_capture, serial) => {
		recorded.push(serial);
	});

	await helper.startCapture(CHAT_PID, "Aardvark Chat");
	await helper.startCapture(steam.pid, "Steam");
	manager.stop();

	// Only Steam's capture records it.
	expect(recorded).toEqual([50]);
});
