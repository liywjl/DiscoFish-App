// @vitest-environment node
import http from "node:http";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "d".repeat(64);

let server: ServerApi;
let port: number;

beforeAll(async () => {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	port = server.state.port;
});

afterAll(async () => {
	await server.close();
});

function rawUpgrade(host: string, path = "/api/stream-ws"): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = net.connect(port, "127.0.0.1", () => {
			socket.write(
				[
					`GET ${path} HTTP/1.1`,
					`Host: ${host}`,
					"Upgrade: websocket",
					"Connection: Upgrade",
					"Sec-WebSocket-Version: 13",
					"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
					"",
					"",
				].join("\r\n"),
			);
		});
		let response = "";
		socket.on("data", (chunk) => {
			response += chunk.toString();
		});
		socket.on("close", () => resolve(response.split("\r\n")[0]));
		socket.on("error", reject);
		socket.setTimeout(2000, () => socket.destroy());
	});
}

function request(
	options: http.RequestOptions,
	body?: string,
): Promise<{
	status: number;
	headers: http.IncomingHttpHeaders;
	text: string;
}> {
	return new Promise((resolve, reject) => {
		const req = http.request({ host: "127.0.0.1", port, ...options }, (res) => {
			let text = "";
			res.on("data", (chunk) => {
				text += chunk.toString();
			});
			res.on("end", () =>
				resolve({ status: res.statusCode ?? 0, headers: res.headers, text }),
			);
		});
		req.on("error", reject);
		req.end(body);
	});
}

function openListener(
	url: string,
	headers: Record<string, string>,
): Promise<"open" | "rejected"> {
	return new Promise((resolve) => {
		const ws = new WebSocket(url, { headers });
		ws.on("open", () => {
			ws.close();
			resolve("open");
		});
		ws.on("error", () => resolve("rejected"));
	});
}

describe("malformed upgrade requests", () => {
	it("answers a bad Host header with 400 and keeps serving", async () => {
		expect(await rawUpgrade("a:99999")).toBe("HTTP/1.1 400 Bad Request");
		const response = await request({ path: "/api/host/streams" });
		expect(response.status).toBe(403);
	});
});

describe("DNS rebinding", () => {
	it("refuses listener sockets addressed to a public name", async () => {
		expect(await rawUpgrade(`attacker.example:${port}`)).toBe(
			"HTTP/1.1 403 Forbidden",
		);
	});

	it("tells a browser on a public name where to find the real address", async () => {
		const response = await request({
			path: "/",
			headers: { host: `attacker.example:${port}` },
		});
		expect(response.status).toBe(403);
		expect(response.headers["content-type"]).toMatch(/^text\/plain/);
		expect(response.text).toContain("scan its QR code");
	});

	it("keeps API refusals as JSON", async () => {
		const response = await request({
			path: "/api/host/streams",
			headers: { host: `attacker.example:${port}` },
		});
		expect(response.status).toBe(403);
		expect(JSON.parse(response.text)).toEqual({ error: "Unknown host" });
	});

	it("serves names a LAN listener would type", async () => {
		for (const host of [`127.0.0.1:${port}`, `discofish-host.local:${port}`]) {
			const response = await request({
				path: "/api/host/streams",
				headers: { host, "x-control-token": TOKEN },
			});
			expect(response.status).toBe(200);
		}
	});

	it("accepts listeners arriving through a loopback tunnel such as P2P or Iroh", async () => {
		const tunnel = net.createServer((incoming) => {
			const outgoing = net.connect(port, "127.0.0.1");
			incoming.pipe(outgoing).pipe(incoming);
			incoming.on("error", () => outgoing.destroy());
			outgoing.on("error", () => incoming.destroy());
		});
		await new Promise<void>((resolve) =>
			tunnel.listen(0, "127.0.0.1", resolve),
		);
		const tunnelPort = (tunnel.address() as net.AddressInfo).port;
		try {
			expect(
				await openListener(`ws://127.0.0.1:${tunnelPort}/api/stream-ws`, {
					origin: `http://127.0.0.1:${tunnelPort}`,
				}),
			).toBe("open");
		} finally {
			tunnel.close();
		}
	});
});

describe("request errors", () => {
	it("checks the control token before parsing a host request body", async () => {
		const response = await request(
			{
				method: "POST",
				path: "/api/host/channel-command",
				headers: { "content-type": "application/json" },
			},
			"{not json",
		);
		expect(response.status).toBe(403);
	});

	it("answers invalid JSON without a stack trace or framework banner", async () => {
		const response = await request(
			{
				method: "POST",
				path: "/api/host/channel-command",
				headers: {
					"content-type": "application/json",
					"x-control-token": TOKEN,
				},
			},
			"{not json",
		);
		expect(response.status).toBe(400);
		expect(JSON.parse(response.text)).toEqual({ error: "Bad Request" });
		expect(response.text).not.toMatch(/SyntaxError|node_modules|\bat /);
		expect(response.headers["x-powered-by"]).toBeUndefined();
	});
});
