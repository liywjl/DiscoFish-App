// @vitest-environment node
import { once } from "node:events";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { HelperFrameKind } from "@discofish/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import * as timelineProtocol from "../../shared/timeline-protocol";
import { createAudioServer } from "./server";
import { TimelineOpusEncoder } from "./server/opus-encoder";
import type { ServerApi } from "./server/state-types";

const TOKEN = "l".repeat(64);
type Command = Record<string, unknown>;

let server: ServerApi | undefined;
let port = 0;
const sockets: WebSocket[] = [];
const rawSockets: net.Socket[] = [];

afterEach(async () => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const socket of sockets.splice(0)) socket.terminate();
	for (const socket of rawSockets.splice(0)) socket.destroy();
	await server?.close();
	server = undefined;
});

async function startServer() {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	port = server.state.port;
	return server;
}

function api(path: string, body?: unknown) {
	return fetch(`http://127.0.0.1:${port}/api/host/${path}`, {
		method: body === undefined ? "GET" : "POST",
		headers: { "x-control-token": TOKEN, "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

async function connectHelper(
	onCommand: (command: Command, helper: WebSocket) => void = () => {},
) {
	const helper = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=${TOKEN}`,
	);
	sockets.push(helper);
	helper.on("message", (raw) => onCommand(JSON.parse(raw.toString()), helper));
	await once(helper, "open");
	return helper;
}

async function registerStream(helper: WebSocket, streamId = "window_1") {
	helper.send(
		JSON.stringify({
			type: "register_stream",
			streamId,
			appPid: 1,
			appName: "Fixture",
		}),
	);
	await vi.waitFor(() =>
		expect(server?.state.streams.has(streamId)).toBe(true),
	);
}

async function connectListener() {
	const listener = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	sockets.push(listener);
	await once(listener, "open");
	return listener;
}

function nextControl(socket: WebSocket, type: string): Promise<Command> {
	return new Promise((resolve) => {
		function receive(data: WebSocket.RawData, isBinary: boolean) {
			if (isBinary) return;
			const message = JSON.parse(data.toString());
			if (message.type !== type) return;
			socket.off("message", receive);
			resolve(message);
		}
		socket.on("message", receive);
	});
}

function nextAudio(socket: WebSocket) {
	return new Promise<void>((resolve) => {
		function receive(_data: WebSocket.RawData, isBinary: boolean) {
			if (!isBinary) return;
			socket.off("message", receive);
			resolve();
		}
		socket.on("message", receive);
	});
}

async function subscribe(listener: WebSocket, target: Command) {
	const subscribed = nextControl(listener, "subscribed");
	listener.send(JSON.stringify({ type: "subscribe", ...target }));
	return subscribed;
}

async function createChannels(ids: string[], streamIds: string[] = []) {
	const response = await api("channels", {
		channels: ids.map((id) => ({ id, name: id, inputs: [], streamIds })),
	});
	expect(response.status).toBe(200);
}

async function listenerCount() {
	return (await (await api("channels")).json()).listenerCount;
}

function audioFrame(streamNumber = 1) {
	const frame = Buffer.alloc(8 + 960 * 2 * Float32Array.BYTES_PER_ELEMENT);
	frame.writeUInt32LE(HelperFrameKind.window, 0);
	frame.writeUInt32LE(streamNumber, 4);
	return frame;
}

describe("legacy helper window and app lists", () => {
	it("answers with the helper's next reply instead of the previous list", async () => {
		await startServer();
		const replies = [
			{ windows: [{ windowID: 1, title: "Old" }], delayMs: 0 },
			{ windows: [{ windowID: 2, title: "New" }], delayMs: 150 },
			{ windows: [], delayMs: 0 },
		];
		await connectHelper((command, helper) => {
			if (command.type !== "list_windows") return;
			const reply = replies.shift();
			setTimeout(
				() =>
					helper.send(
						JSON.stringify({ type: "windows_list", windows: reply?.windows }),
					),
				reply?.delayMs,
			);
		});
		const titles = async () => {
			const body = await (await api("windows")).json();
			return body.windows.map((window: { title: string }) => window.title);
		};
		expect(await titles()).toEqual(["Old"]);
		expect(await titles()).toEqual(["New"]);
		const started = Date.now();
		expect(await titles()).toEqual([]);
		expect(Date.now() - started).toBeLessThan(1000);
	});
});

describe("listener subscriptions", () => {
	it("detaches and tells listeners when their channel is removed", async () => {
		await startServer();
		await createChannels(["party"]);
		const listener = await connectListener();
		await subscribe(listener, { channelId: "party" });
		expect(await listenerCount()).toBe(1);
		const removed = nextControl(listener, "server_error");
		await createChannels([]);
		expect(await removed).toMatchObject({ code: "channel_removed" });
		expect(await listenerCount()).toBe(0);
	});

	it("replies with an error when the channel does not exist", async () => {
		await startServer();
		const listener = await connectListener();
		const failure = nextControl(listener, "server_error");
		listener.send(JSON.stringify({ type: "subscribe", channelId: "missing" }));
		expect(await failure).toMatchObject({ code: "subscription_unavailable" });
		expect(await listenerCount()).toBe(0);
	});

	it("rejects channel lists with empty or duplicate ids", async () => {
		await startServer();
		const channel = { name: "Room", inputs: [], streamIds: [] };
		for (const channels of [
			[{ ...channel, id: "" }],
			[
				{ ...channel, id: "same" },
				{ ...channel, id: "same" },
			],
		]) {
			expect((await api("channels", { channels })).status).toBe(400);
		}
		expect(server?.state.channels.size).toBe(0);
	});

	it("sends Opus subscribers only the Opus packet", async () => {
		await startServer();
		const helper = await connectHelper();
		await registerStream(helper);
		await createChannels(["music"], ["window_1"]);
		const listener = await connectListener();
		expect(
			await subscribe(listener, { channelId: "music", codecs: ["opus"] }),
		).toMatchObject({ codec: "opus" });
		const encode = vi.spyOn(timelineProtocol, "encodeTimelineAudioPacket");
		const arrived = nextAudio(listener);
		helper.send(audioFrame());
		await arrived;
		expect(encode.mock.calls.map(([metadata]) => metadata.codec)).toEqual([
			"opus",
		]);
	});
});

describe("helper lifecycle", () => {
	it("detaches stream listeners and releases encoders when the helper leaves", async () => {
		await startServer();
		const helper = await connectHelper();
		await registerStream(helper);
		await createChannels(["music"], ["window_1"]);
		const streamListener = await connectListener();
		const channelListener = await connectListener();
		await subscribe(streamListener, { streamId: "window_1" });
		await subscribe(channelListener, { channelId: "music", codecs: ["opus"] });
		const arrived = nextAudio(channelListener);
		helper.send(audioFrame());
		await arrived;
		const destroy = vi.spyOn(TimelineOpusEncoder.prototype, "destroy");
		const ended = nextControl(streamListener, "stream_ended");
		helper.close();
		expect(await ended).toMatchObject({ streamId: "window_1" });
		await vi.waitFor(() => expect(server?.state.helperConnected).toBe(false));
		expect(destroy).toHaveBeenCalled();
		const perf = await (await api("perf")).json();
		expect(
			perf.users.clients.map((client: Command) => client.streamId),
		).toEqual([undefined, undefined]);
		expect(await listenerCount()).toBe(1);
	});

	it("closes the previous helper when a new one connects", async () => {
		await startServer();
		const first = await connectHelper();
		await registerStream(first);
		const firstClosed = once(first, "close");
		await connectHelper();
		const [code] = await firstClosed;
		expect(code).toBe(4001);
		expect(server?.state.streams.size).toBe(0);
		expect(server?.state.helperConnected).toBe(true);
	});

	it("reads text frames as control messages regardless of their first byte", async () => {
		await startServer();
		const helper = await connectHelper();
		helper.send(
			` ${JSON.stringify({ type: "register_stream", streamId: "window_7", appPid: 7 })}`,
		);
		await vi.waitFor(() =>
			expect(server?.state.streams.has("window_7")).toBe(true),
		);
	});

	it("reports malformed control messages instead of treating them as audio", async () => {
		await startServer();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const helper = await connectHelper();
		helper.send("{not json");
		await vi.waitFor(() =>
			expect(warn).toHaveBeenCalledWith(
				"[helper] ignoring malformed control message",
			),
		);
	});
});

describe("capture start", () => {
	it("refuses to start a capture for a missing channel", async () => {
		await startServer();
		const commands: string[] = [];
		await connectHelper((command) => commands.push(String(command.type)));
		const response = await api("start-window", {
			windowID: 42,
			channelId: "missing",
		});
		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({
			code: "CHANNEL_UNAVAILABLE",
		});
		await delay(30);
		expect(commands).not.toContain("start_window_capture");
	});
});

describe("stale listeners", () => {
	it("drops a peer that stops responding without waiting for a close handshake", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		await startServer();
		const socket = net.connect(port, "127.0.0.1");
		rawSockets.push(socket);
		await once(socket, "connect");
		socket.write(
			[
				"GET /api/stream-ws HTTP/1.1",
				`Host: 127.0.0.1:${port}`,
				"Upgrade: websocket",
				"Connection: Upgrade",
				"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
				"Sec-WebSocket-Version: 13",
				"",
				"",
			].join("\r\n"),
		);
		const resources = async () =>
			(await (await api("perf")).json()).resources.webSocketClients;
		await vi.waitFor(async () => expect(await resources()).toBe(1));
		for (let round = 0; round < 5; round++) {
			vi.advanceTimersByTime(4000);
			await delay(20);
		}
		await vi.waitFor(async () => expect(await resources()).toBe(0));
	});
});

describe("channel timeline continuity", () => {
	function nextFirstFrameIndex(socket: WebSocket) {
		return new Promise<number>((resolve) => {
			function receive(data: Buffer, isBinary: boolean) {
				if (!isBinary) return;
				socket.off("message", receive);
				const packet = timelineProtocol.decodeTimelineAudioPacket(data);
				resolve(packet?.metadata.firstFrameIndex ?? -1);
			}
			socket.on("message", receive);
		});
	}

	async function sendAndReadIndex(
		helper: WebSocket,
		listener: WebSocket,
		streamNumber: number,
	) {
		const index = nextFirstFrameIndex(listener);
		helper.send(audioFrame(streamNumber));
		return index;
	}

	it("keeps counting when the host changes a channel's inputs", async () => {
		await startServer();
		const helper = await connectHelper();
		await registerStream(helper, "window_1");
		await registerStream(helper, "window_2");
		await createChannels(["red"], ["window_1"]);
		const listener = await connectListener();
		await subscribe(listener, { channelId: "red" });

		const before = await sendAndReadIndex(helper, listener, 1);
		await createChannels(["red"], ["window_2"]);
		const after = await sendAndReadIndex(helper, listener, 2);

		expect(after).toBeGreaterThan(before);
	});

	it("keeps counting when the capture helper reconnects", async () => {
		await startServer();
		const helper = await connectHelper();
		await registerStream(helper);
		await createChannels(["red"], ["window_1"]);
		const listener = await connectListener();
		await subscribe(listener, { channelId: "red" });
		const before = await sendAndReadIndex(helper, listener, 1);

		const replacement = await connectHelper();
		await registerStream(replacement);
		const after = await sendAndReadIndex(replacement, listener, 1);

		expect(after).toBeGreaterThan(before);
	});
});
