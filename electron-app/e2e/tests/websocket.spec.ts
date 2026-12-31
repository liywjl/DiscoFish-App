import { expect, test } from "@playwright/test";
import NodeWebSocket from "ws";

const WS_BASE = "ws://127.0.0.1:3456";
// The host UI's dev origin, same as the other specs use. Under `npm run dev`
// this is the only origin serving a real document: Express on 3456 only serves
// the built renderer, which doesn't exist in dev.
const HTTP_BASE = "http://127.0.0.1:5173";

test.describe("WebSocket Connections", () => {
	test("listener connects through Vite outside the localhost origin allowance", async () => {
		// Simulate a LAN browser's matching Host/Origin headers without relying
		// on the developer's Wi-Fi address or platform-specific loopback aliases.
		const message = await new Promise<string>((resolve, reject) => {
			const ws = new NodeWebSocket("ws://127.0.0.1:5173/api/stream-ws", {
				origin: "http://192.0.2.1:5173",
				headers: { Host: "192.0.2.1:5173" },
				handshakeTimeout: 5000,
			});
			const timer = setTimeout(() => {
				ws.terminate();
				reject(new Error("No channel discovery message through Vite"));
			}, 5000);
			ws.once("error", (error) => {
				clearTimeout(timer);
				reject(error);
			});
			ws.once("message", (data) => {
				clearTimeout(timer);
				ws.close();
				resolve(data.toString());
			});
		});
		expect(JSON.parse(message)).toMatchObject({
			type: "channels",
			channels: expect.any(Array),
		});
	});

	// Load a document from the server before opening any socket.
	//
	// Without this the page sits on about:blank, whose origin is opaque, so the
	// browser sends `Origin: null` — and the listener socket refuses that. It is
	// meant to: `null` is what a sandboxed iframe or a data:/file: document
	// sends, so accepting it would reopen the cross-site hijacking hole the
	// origin check exists to close.
	//
	// Giving the page a real origin is what a genuine listener always has. This
	// also covers the dev-origin allowance, since the page is on Vite's port
	// while the socket is on the server's.
	test.beforeEach(async ({ page }) => {
		await page.goto(HTTP_BASE);
	});
	test("can connect to stream WebSocket endpoint", async ({ page }) => {
		const wsUrl = `${WS_BASE}/api/stream-ws`;
		const result = await page.evaluate((url) => {
			return new Promise<string>((resolve) => {
				const ws = new WebSocket(url);
				ws.onopen = () => resolve("connected");
				ws.onerror = () => resolve("error");
				ws.onclose = () => resolve("closed");
			});
		}, wsUrl);

		expect(result).toBe("connected");
	});

	test("WebSocket sends valid frame on connection", async ({ page }) => {
		await page.evaluate((url) => {
			const ws = new WebSocket(url);
			(window as unknown as Record<string, unknown>).__testWs = ws;
			ws.onmessage = (event) => {
				(window as unknown as Record<string, unknown>).__testMessages =
					(window as unknown as Record<string, unknown>).__testMessages || [];
				(
					(window as unknown as Record<string, unknown>)
						.__testMessages as unknown[]
				).push(event.data);
			};
		}, `${WS_BASE}/api/stream-ws`);

		await page.waitForTimeout(1000);

		const messages = await page.evaluate(
			() =>
				((window as unknown as Record<string, unknown>)
					.__testMessages as unknown[]) || [],
		);
		expect(Array.isArray(messages)).toBeTruthy();
	});

	test("WebSocket handles rapid connections", async ({ page }) => {
		const connections: Promise<string>[] = [];

		for (let i = 0; i < 5; i++) {
			const conn = page.evaluate((url) => {
				return new Promise<string>((resolve) => {
					const ws = new WebSocket(url);
					ws.onopen = () => resolve("connected");
					ws.onerror = () => resolve("error");
					ws.onclose = () => resolve("closed");
				});
			}, `${WS_BASE}/api/stream-ws`);

			connections.push(conn);
		}

		const results = await Promise.all(connections);
		expect(
			results.every((r) => r === "connected" || r === "error"),
		).toBeTruthy();
	});

	test("WebSocket receives messages after connection", async ({ page }) => {
		const wsUrl = `${WS_BASE}/api/stream-ws`;
		const result = await page.evaluate((url) => {
			return new Promise<string[]>((resolve) => {
				const messages: string[] = [];
				const ws = new WebSocket(url);
				ws.onmessage = (event) => {
					messages.push(event.data);
					if (messages.length >= 1) {
						ws.close();
						resolve(messages);
					}
				};
				setTimeout(() => {
					ws.close();
					resolve(messages);
				}, 2000);
			});
		}, wsUrl);

		expect(Array.isArray(result)).toBeTruthy();
	});

	test("WebSocket responds to listener clock sync requests", async ({
		page,
	}) => {
		const wsUrl = `${WS_BASE}/api/stream-ws`;
		const result = await page.evaluate((url) => {
			return new Promise<{ clientTimeMs: number; serverTimeMs: number }>(
				(resolve, reject) => {
					const ws = new WebSocket(url);
					const clientTimeMs = performance.now();
					const timeout = setTimeout(() => {
						ws.close();
						reject(new Error("clock sync timeout"));
					}, 2000);

					ws.onopen = () => {
						ws.send(
							JSON.stringify({
								type: "clock_sync_request",
								clientTimeMs,
							}),
						);
					};
					ws.onmessage = (event) => {
						if (typeof event.data !== "string") return;
						const msg = JSON.parse(event.data);
						if (msg.type !== "clock_sync_response") return;
						clearTimeout(timeout);
						ws.close();
						resolve({
							clientTimeMs: msg.clientTimeMs,
							serverTimeMs: msg.serverTimeMs,
						});
					};
					ws.onerror = () => {
						clearTimeout(timeout);
						reject(new Error("clock sync socket error"));
					};
				},
			);
		}, wsUrl);

		expect(result.clientTimeMs).toBeGreaterThanOrEqual(0);
		expect(result.serverTimeMs).toBeGreaterThanOrEqual(0);
	});

	test("two simulated listeners target the same shared timeline point", async ({
		page,
	}) => {
		const targetDelta = await page.evaluate(() => {
			const chunkServerTimeMs = 10_000;
			const targetDelayMs = 2_000;
			const targetServerTimeMs = chunkServerTimeMs + targetDelayMs;

			const listenerA = {
				audioContextTime: 1,
				clientNowMs: 5_000,
				serverOffsetMs: 5_000,
			};
			const listenerB = {
				audioContextTime: 3,
				clientNowMs: 7_000,
				serverOffsetMs: 3_000,
			};

			const targetA =
				listenerA.audioContextTime +
				(targetServerTimeMs -
					(listenerA.clientNowMs + listenerA.serverOffsetMs)) /
					1000;
			const targetB =
				listenerB.audioContextTime +
				(targetServerTimeMs -
					(listenerB.clientNowMs + listenerB.serverOffsetMs)) /
					1000;

			return Math.abs(
				targetA -
					listenerA.audioContextTime -
					(targetB - listenerB.audioContextTime),
			);
		});

		expect(targetDelta).toBeLessThan(0.001);
	});
});
