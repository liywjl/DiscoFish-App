// @vitest-environment node
import { once } from "node:events";
import net from "node:net";
import { HelperFrameKind } from "@discofish/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { AudioLevelsMessage } from "../../shared/host-events";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

const TOKEN = "host-events-test";
const FRAMES = 960;
let server: ServerApi;
let port: number;
const sockets: WebSocket[] = [];

async function freePort() {
	const reservation = net.createServer();
	reservation.listen(0, "127.0.0.1");
	await once(reservation, "listening");
	const { port } = reservation.address() as net.AddressInfo;
	await new Promise<void>((resolve) => reservation.close(() => resolve()));
	return port;
}

function connect(path: string) {
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	sockets.push(socket);
	return socket;
}

async function open(path: string) {
	const socket = connect(path);
	await once(socket, "open");
	return socket;
}

async function connectHelper() {
	const helper = await open(`/api/audio-input?token=${TOKEN}`);
	helper.send(
		JSON.stringify({
			type: "register_stream",
			streamId: "window_1",
			appPid: 1,
			appName: "Fixture",
		}),
	);
	await vi.waitFor(() =>
		expect(server.state.streams.has("window_1")).toBe(true),
	);
	return helper;
}

function loudFrame() {
	const packet = Buffer.alloc(8 + FRAMES * 2 * Float32Array.BYTES_PER_ELEMENT);
	packet.writeUInt32LE(HelperFrameKind.window, 0);
	packet.writeUInt32LE(1, 4);
	for (let offset = 8; offset < packet.length; offset += 4)
		packet.writeFloatLE(0.5, offset);
	return packet;
}

function collectText(path: string) {
	const messages: { type: string }[] = [];
	connect(path).on("message", (data, binary) => {
		if (!binary) messages.push(JSON.parse(data.toString()));
	});
	return messages;
}

function audioLevels(messages: { type: string }[]) {
	return messages.filter(
		(message): message is AudioLevelsMessage => message.type === "audio_levels",
	);
}

beforeEach(async () => {
	port = await freePort();
	server = createAudioServer({ port, controlToken: TOKEN });
	await server.ready;
});

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
});

it("pushes meter levels to the authenticated host and never to listeners", async () => {
	const helper = await connectHelper();
	const listenerMessages = collectText("/api/stream-ws");
	const hostMessages = collectText(`/api/host/events-ws?token=${TOKEN}`);
	await vi.waitFor(() => expect(audioLevels(hostMessages)).toHaveLength(1));
	expect(audioLevels(hostMessages)[0].streamLevels).toEqual({});

	helper.send(loudFrame());
	await vi.waitFor(() =>
		expect(
			audioLevels(hostMessages).at(-1)?.streamLevels.window_1,
		).toBeGreaterThan(0),
	);
	expect(listenerMessages.map((message) => message.type)).toContain("channels");
	expect(audioLevels(listenerMessages)).toEqual([]);
});
