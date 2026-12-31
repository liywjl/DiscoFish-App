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
});
