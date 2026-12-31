// @vitest-environment node
import { once } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "l".repeat(64);
type Message = Record<string, unknown>;

let server: ServerApi;
let listener: WebSocket;
let messages: Message[];

beforeEach(async () => {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	messages = [];
	listener = new WebSocket(`ws://127.0.0.1:${server.state.port}/api/stream-ws`);
	listener.on("message", (raw, isBinary) => {
		if (!isBinary) messages.push(JSON.parse(raw.toString()));
	});
	await once(listener, "open");
});

afterEach(async () => {
	listener.terminate();
	await server.close();
});

function command(body: Message) {
	return fetch(
		`http://127.0.0.1:${server.state.port}/api/host/channel-command`,
		{
			method: "POST",
			headers: { "x-control-token": TOKEN, "content-type": "application/json" },
			body: JSON.stringify(body),
		},
	);
}

function received(message: Message) {
	return vi.waitFor(() =>
		expect(messages).toContainEqual(expect.objectContaining(message)),
	);
}

describe("a listener losing its subscription", () => {
	it("is told which channel was removed", async () => {
		await command({ action: "create", id: "red", name: "Red" });
		listener.send(JSON.stringify({ type: "subscribe", channelId: "red" }));
		await received({ type: "subscribed", channelId: "red" });

		await command({ action: "remove", id: "red" });

		await received({ code: "channel_removed", channelId: "red" });
	});

	it("is told which channel was unavailable", async () => {
		listener.send(JSON.stringify({ type: "subscribe", channelId: "gone" }));

		await received({ code: "subscription_unavailable", channelId: "gone" });
	});
});
