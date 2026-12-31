// @vitest-environment node
import { once } from "node:events";
import { expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import { testChannel } from "../testing/channel";

it("admits listeners beyond the previous 640-connection cap and preserves existing connections", async () => {
	const port = 34606;
	const server = createAudioServer({ port, controlToken: "capacity-test" });
	const clients: WebSocket[] = [];
	try {
		const url = `ws://127.0.0.1:${port}/api/stream-ws`;
		for (let offset = 0; offset < 672; offset += 32) {
			await Promise.all(
				Array.from({ length: 32 }, async () => {
					const client = new WebSocket(url);
					clients.push(client);
					await once(client, "open");
				}),
			);
		}
		expect(clients).toHaveLength(672);
		for (let index = 0; index < 24; index++) {
			const id = `channel-${index}`;
			server.state.channels.set(id, testChannel(id));
		}
		const readChannels = async () => {
			const response = await fetch(
				`http://127.0.0.1:${port}/api/host/channels`,
				{ headers: { "x-control-token": "capacity-test" } },
			);
			return response.json();
		};
		expect((await readChannels()).listenerCount).toBe(0);
		const subscribed = new Promise<void>((resolve) => {
			const handle = (data: WebSocket.RawData) => {
				if (JSON.parse(data.toString()).type !== "subscribed") return;
				clients[0].off("message", handle);
				resolve();
			};
			clients[0].on("message", handle);
		});
		clients[0].send(
			JSON.stringify({ type: "subscribe", channelId: "channel-0" }),
		);
		await subscribed;
		expect((await readChannels()).listenerCount).toBe(1);
		const existing = clients[0];
		const pong = once(existing, "pong");
		existing.ping();
		await pong;
		const closed = once(existing, "close");
		existing.close();
		await closed;
		const replacement = new WebSocket(url);
		clients.push(replacement);
		await once(replacement, "open");
	} finally {
		for (const client of clients) client.terminate();
		await server.close();
	}
}, 20000);
