// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { encodeStreamId, LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

const TOKEN = "c".repeat(64);
const APP_PID = 100;

type RecorderState = { label: string; child: unknown; serial: number | null };

let server: ServerApi | null = null;
let helper: LinuxHelperManager | null = null;

afterEach(async () => {
	helper?.stop();
	await server?.close();
	helper = null;
	server = null;
	vi.restoreAllMocks();
});

function playerStream(serial: number, pid: number): pipewire.AudioTarget {
	return { serial, appName: "Player", title: "Audio", pid, binary: "player" };
}

async function api(path: string, body: unknown) {
	const response = await fetch(
		`http://127.0.0.1:${server?.state.port}/api/host/${path}`,
		{
			method: "POST",
			headers: { "x-control-token": TOKEN, "content-type": "application/json" },
			body: JSON.stringify(body),
		},
	);
	expect(response.ok).toBe(true);
}

function addRow(channelId: string, windowID: number) {
	return api("start-capture", {
		channelId,
		source: {
			kind: "window",
			windowID,
			title: "Audio",
			ownerPID: APP_PID,
			ownerAppName: "Player",
		},
	});
}

async function hostWithPlayer(streams: pipewire.AudioTarget[]) {
	vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
		ok: true,
		missing: [],
	});
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams,
	});
	vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue(streams);
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ name: "Player", binary: "player", pid: APP_PID },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);

	server = createAudioServer({
		port: 0,
		controlToken: TOKEN,
		platform: "linux",
	});
	await server.ready;
	await api("channels", {
		channels: [
			{ id: "friends", name: "Friends", inputs: [], streamIds: [] },
			{ id: "booth", name: "Booth", inputs: [], streamIds: [] },
		],
	});

	const linux = new LinuxHelperManager({
		serverPort: server.state.port,
		controlToken: TOKEN,
	});
	helper = linux;
	const recorded = new Map<string, number>();
	vi.spyOn(
		linux as unknown as {
			spawnRecorder(state: RecorderState, serial: number): void;
		},
		"spawnRecorder",
	).mockImplementation((state, serial) => {
		state.child = Object.assign(new EventEmitter(), { kill: vi.fn() });
		state.serial = serial;
		recorded.set(state.label, serial);
	});
	linux.start();
	await vi.waitFor(() => expect(server?.state.helperConnected).toBe(true));
	return recorded;
}

it("keeps playing an app in its channel when another channel takes one of its streams", async () => {
	// One channel's listeners get the player, another's get the stream it plays.
	// The channels have different listeners, so neither hears it twice.
	const song = playerStream(40, APP_PID);
	const recorded = await hostWithPlayer([song]);

	await addRow("booth", encodeStreamId(song.serial));
	await addRow("friends", APP_PID);
	await new Promise((resolve) => setTimeout(resolve, 1500));

	expect(recorded.get("Player - Application stream")).toBe(song.serial);
});

it("still leaves a stream chosen in the same channel to its own row", async () => {
	const firstWindow = playerStream(40, APP_PID);
	const secondWindow = playerStream(186, 200);
	const recorded = await hostWithPlayer([firstWindow, secondWindow]);

	await addRow("friends", encodeStreamId(firstWindow.serial));
	await addRow("friends", APP_PID);
	await new Promise((resolve) => setTimeout(resolve, 1500));

	expect(recorded.get("Player - Application stream")).toBe(secondWindow.serial);
});
