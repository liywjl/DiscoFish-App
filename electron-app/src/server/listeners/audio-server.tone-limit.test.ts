// @vitest-environment node
import { once } from "node:events";
import { afterEach, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

let server: ServerApi | undefined;
const clients: WebSocket[] = [];

afterEach(async () => {
	for (const client of clients.splice(0)) client.terminate();
	await server?.close();
	server = undefined;
});

async function startTone(port: number) {
	const client = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	clients.push(client);
	const replies: { type?: string; code?: string }[] = [];
	client.on("message", (data, isBinary) => {
		if (!isBinary) replies.push(JSON.parse(data.toString()));
	});
	await once(client, "open");
	client.send(
		JSON.stringify({ type: "subscribe_debug_tone", durationMs: 10000 }),
	);
	await new Promise((resolve) => setTimeout(resolve, 50));
	return replies;
}

// Each tone costs the host an encode and a send every 100ms, for a few bytes from
// a peer with no code or token. Thousands take audio away from real listeners.
it("refuses debug tones beyond a small number at once", async () => {
	server = createAudioServer({ port: 0, controlToken: "c".repeat(64) });
	await server.ready;
	const replies = [];
	for (let tone = 0; tone < 12; tone++) {
		replies.push(await startTone(server.state.port));
	}

	const started = replies.filter((reply) =>
		reply.some(({ type }) => type === "debug_tone_started"),
	);

	expect(started).toHaveLength(8);
	expect(replies[11].map(({ code }) => code)).toContain(
		"subscription_unavailable",
	);
});
