// @vitest-environment node
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

let server: ServerApi | undefined;
let client: WebSocket | undefined;

afterEach(async () => {
	client?.terminate();
	await server?.close();
	server = undefined;
});

async function connectListener() {
	server = createAudioServer({ port: 0, controlToken: "f".repeat(64) });
	await server.ready;
	client = new WebSocket(`ws://127.0.0.1:${server.state.port}/api/stream-ws`);
	client.on("error", () => undefined);
	await once(client, "open");
	return client;
}

// Each held fragment costs the host far more memory than it costs to send, and
// the message limit only counts finished messages.
it("drops a listener holding back a message in many fragments", async () => {
	const listener = await connectListener();
	const closed = once(listener, "close").then(() => true);

	for (let fragment = 0; fragment < 100; fragment++) {
		listener.send("x", { fin: false });
	}
	const wasDropped = await Promise.race([
		closed,
		delay(1000).then(() => false),
	]);

	expect(wasDropped).toBe(true);
});

it("still accepts a message in a few fragments", async () => {
	const listener = await connectListener();
	const greetings: string[] = [];
	listener.on("message", (data) => greetings.push(data.toString()));

	listener.send('{"type":', { fin: false });
	listener.send('"get_streams"}', { fin: true });
	await delay(200);

	expect(listener.readyState).toBe(WebSocket.OPEN);
});
