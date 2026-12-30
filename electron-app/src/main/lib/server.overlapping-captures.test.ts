// @vitest-environment node
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

const TOKEN = "o".repeat(64);
type Command = Record<string, unknown>;

let server: ServerApi;
let helper: WebSocket;
let commands: Command[];

afterEach(async () => {
	helper.terminate();
	await server.close();
});

async function hostChannels(...channelIds: string[]) {
	server = createAudioServer({
		port: 0,
		controlToken: TOKEN,
		macosPermissions: true,
		deviceCapture: true,
	});
	await server.ready;
	commands = [];
	helper = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/audio-input?token=${TOKEN}`,
	);
	helper.on("message", (raw) => commands.push(JSON.parse(raw.toString())));
	await once(helper, "open");
	for (const id of channelIds)
		await post("channel-command", { action: "create", id, name: id });
}

async function post(path: string, body: Command) {
	const response = await fetch(
		`http://127.0.0.1:${server.state.port}/api/host/${path}`,
		{
			method: "POST",
			headers: { "x-control-token": TOKEN, "content-type": "application/json" },
			body: JSON.stringify(body),
		},
	);
	return response.status;
}

const startWindow = (channelId: string) =>
	post("start-window", {
		channelId,
		windowID: 1,
		windowTitle: "Song",
		ownerPID: 7,
		ownerAppName: "Player",
	});
const startMicrophone = (channelId: string) =>
	post("start-microphone", { channelId, deviceUID: "usb", channel: 1 });
const startDevice = (channelId: string) =>
	post("start-device", { channelId, deviceUID: "loopback", firstChannel: 1 });
const removeChannel = (id: string) =>
	post("channel-command", { action: "remove", id });

function commandsOf(type: string) {
	return commands.filter((command) => command.type === type);
}

async function nextRequest(type: string, position: number) {
	return vi.waitFor(() => {
		const command = commandsOf(type)[position];
		expect(command).toBeDefined();
		return command;
	});
}

async function answer(type: string, position: number, reply: Command) {
	const { requestId } = await nextRequest(type, position);
	helper.send(JSON.stringify({ requestId, ...reply }));
}

async function answerAll(
	start: Promise<number>,
	type: string,
	position: number,
	reply: Command,
) {
	await answer(type, position, reply);
	return start;
}

async function stopsSent() {
	await new Promise((resolve) => setTimeout(resolve, 30));
	return commandsOf("stop_capture").map((command) => command.streamId);
}

const started = { type: "capture_started" };
const refused = {
	type: "capture_error",
	code: "capture_failed",
	error: "Window not found",
};

describe("captures shared while one of them is starting", () => {
	it("keeps a window playing when it moves to another channel at once", async () => {
		await hostChannels("one", "two");
		await answerAll(startWindow("one"), "start_window_capture", 0, started);

		const joining = startWindow("two");
		await nextRequest("start_window_capture", 1);
		await removeChannel("one");
		const status = await answerAll(joining, "start_window_capture", 1, started);

		expect(status).toBe(200);
		expect(server.state.channels.get("two")?.streamIds).toEqual(["window_1"]);
		expect(await stopsSent()).toEqual([]);
	});

	it("keeps a microphone playing when it moves to another channel at once", async () => {
		await hostChannels("one", "two");
		const reply = { type: "microphone_response", streamId: "microphone_7_1" };
		await answerAll(
			startMicrophone("one"),
			"start_microphone_capture",
			0,
			reply,
		);

		const joining = startMicrophone("two");
		await nextRequest("start_microphone_capture", 1);
		await removeChannel("one");
		await answerAll(joining, "start_microphone_capture", 1, reply);

		expect(await stopsSent()).toEqual([]);
	});

	it("keeps a device playing when it moves to another channel at once", async () => {
		await hostChannels("one", "two");
		const reply = { type: "device_response", streamId: "device_7_1" };
		await answerAll(startDevice("one"), "start_device_capture", 0, reply);

		const joining = startDevice("two");
		await nextRequest("start_device_capture", 1);
		await removeChannel("one");
		await answerAll(joining, "start_device_capture", 1, reply);

		expect(await stopsSent()).toEqual([]);
	});

	it("keeps a device in its channel when it is refused for a removed one", async () => {
		await hostChannels("one", "two");
		const reply = { type: "device_response", streamId: "device_7_1" };
		await answerAll(startDevice("one"), "start_device_capture", 0, reply);

		const joining = startDevice("two");
		await nextRequest("start_device_capture", 1);
		await removeChannel("two");
		const status = await answerAll(joining, "start_device_capture", 1, reply);

		expect(status).toBe(409);
		expect(await stopsSent()).toEqual([]);
	});

	it("stops a window nobody uses once its last start is refused", async () => {
		await hostChannels("one", "two");
		await answerAll(startWindow("one"), "start_window_capture", 0, started);

		const joining = startWindow("two");
		await nextRequest("start_window_capture", 1);
		await removeChannel("one");
		await answerAll(joining, "start_window_capture", 1, refused);

		expect(await stopsSent()).toEqual(["window_1"]);
	});
});

describe("a capture start the host reports as failed", () => {
	it("is called off, in case the helper is still working on it", async () => {
		await hostChannels("one");

		const status = await answerAll(
			startWindow("one"),
			"start_window_capture",
			0,
			refused,
		);

		expect(status).toBe(503);
		expect(await stopsSent()).toEqual(["window_1"]);
	});

	it("leaves the window playing in a channel that already has it", async () => {
		await hostChannels("one", "two");
		await answerAll(startWindow("one"), "start_window_capture", 0, started);

		await answerAll(startWindow("two"), "start_window_capture", 1, refused);

		expect(await stopsSent()).toEqual([]);
	});
});
