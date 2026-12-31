// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { createAudioServer } from "../../../server/audio-server";
import type { ServerApi } from "../../../server/server-state";
import { LinuxHelperManager } from "./helper";
import { encodeStreamId } from "./input-ids";
import * as pipewire from "./pipewire";
import {
	audioStream,
	fakeAudioGraph,
	fakeRecorders,
	fakeRunningApps,
	serialsOf,
} from "./testing/captures";

const TOKEN = "c".repeat(64);
const APP_PID = 100;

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
	return audioStream(serial, { pid, binary: "player" });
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

function addRow(channelId: string, id: number) {
	return api("start-capture", {
		channelId,
		source: {
			kind: "app",
			id,
			title: "Audio",
			appPid: APP_PID,
			appName: "Player",
		},
	});
}

async function hostWithPlayer(streams: pipewire.AudioTarget[]) {
	vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
		ok: true,
		missing: [],
	});
	fakeAudioGraph(streams);
	vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue(streams);
	fakeRunningApps([{ name: "Player", binary: "player", pid: APP_PID }]);
	const recorders = fakeRecorders();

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

	helper = new LinuxHelperManager({
		serverPort: server.state.port,
		controlToken: TOKEN,
	});
	helper.start();
	await vi.waitFor(() => expect(server?.state.helperConnected).toBe(true));
	return recorders;
}

it("keeps playing an app in its channel when another channel takes one of its streams", async () => {
	// One channel's listeners get the player, another's get the stream it plays.
	// The channels have different listeners, so neither hears it twice.
	const song = playerStream(40, APP_PID);
	const recorders = await hostWithPlayer([song]);

	await addRow("booth", encodeStreamId(song.serial));
	await addRow("friends", APP_PID);
	await new Promise((resolve) => setTimeout(resolve, 1500));

	expect(serialsOf(recorders)).toEqual([song.serial, song.serial]);
});

it("still leaves a stream chosen in the same channel to its own row", async () => {
	const firstWindow = playerStream(40, APP_PID);
	const secondWindow = playerStream(186, 200);
	const recorders = await hostWithPlayer([firstWindow, secondWindow]);

	await addRow("friends", encodeStreamId(firstWindow.serial));
	await addRow("friends", APP_PID);
	await new Promise((resolve) => setTimeout(resolve, 1500));

	expect(serialsOf(recorders)).toEqual([
		firstWindow.serial,
		secondWindow.serial,
	]);
});
