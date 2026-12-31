// @vitest-environment node
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "c".repeat(64);
let server: ServerApi;
const sockets: WebSocket[] = [];

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
});

describe("a hostile listener frame", () => {
	it("does not throw out of the socket handler", async () => {
		server = createAudioServer({ port: 0, controlToken: TOKEN });
		await server.ready;
		const uncaught: string[] = [];
		const recordUncaught = (error: Error) => uncaught.push(error.message);
		process.on("uncaughtException", recordUncaught);
		const attacker = new WebSocket(
			`ws://127.0.0.1:${server.state.port}/api/stream-ws`,
		);
		sockets.push(attacker);
		await once(attacker, "open");

		attacker.send(
			'{"type":"subscribe","channelId":{"toString":null,"valueOf":null}}',
		);
		await delay(100);
		process.off("uncaughtException", recordUncaught);

		expect(uncaught).toEqual([]);
		const response = await fetch(`http://127.0.0.1:${server.state.port}/`);
		expect(response.status).toBeLessThan(500);
	});
});
