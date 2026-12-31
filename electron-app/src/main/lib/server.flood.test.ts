// @vitest-environment node
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "./server";
import { WS_BACKPRESSURE_SOFT_LIMIT_BYTES } from "./server/backpressure";
import { createHttpApp } from "./server/http-app";
import type { ServerApi } from "./server/state-types";

const TOKEN = "e".repeat(64);

let server: ServerApi | undefined;
const clients: WebSocket[] = [];

afterEach(async () => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const client of clients.splice(0)) client.terminate();
	await server?.close();
	server = undefined;
});

async function startServer(
	options: Partial<Parameters<typeof createAudioServer>[0]> = {},
) {
	server = createAudioServer({ port: 0, controlToken: TOKEN, ...options });
	await server.ready;
	return server.state.port;
}

async function connect(port: number, options?: WebSocket.ClientOptions) {
	const client = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`, options);
	clients.push(client);
	await once(client, "open");
	return client;
}

async function connectAfterGreeting(port: number) {
	const client = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	clients.push(client);
	const greeted = new Promise<void>((resolve) => {
		client.on("message", (data, isBinary) => {
			if (isBinary) return;
			if (JSON.parse(data.toString()).type === "listener_settings") resolve();
		});
	});
	await once(client, "open");
	await greeted;
	return client;
}

async function createChannel(port: number) {
	const response = await fetch(`http://127.0.0.1:${port}/api/host/channels`, {
		method: "POST",
		headers: { "content-type": "application/json", "x-control-token": TOKEN },
		body: JSON.stringify({
			channels: [{ id: "main", name: "Main", inputs: [], streamIds: [] }],
		}),
	});
	expect(response.status).toBe(200);
}

function closesWithin(client: WebSocket, timeoutMs: number) {
	return Promise.race([
		once(client, "close").then(() => true),
		delay(timeoutMs).then(() => false),
	]);
}

async function advancePingRounds(rounds: number) {
	for (let round = 0; round < rounds; round++) {
		vi.advanceTimersByTime(4000);
		await delay(50);
	}
}

function countStreamsMessages(client: WebSocket) {
	const counter = { count: 0 };
	client.on("message", (data, isBinary) => {
		if (isBinary) return;
		if (JSON.parse(data.toString()).type === "channels") counter.count++;
	});
	return counter;
}

describe("listener flood limits", () => {
	it("drops a listener flooding ping frames", async () => {
		const port = await startServer();
		const client = await connect(port);

		for (let ping = 0; ping < 2000; ping++) client.ping();

		await expect(closesWithin(client, 2000)).resolves.toBe(true);
	});

	it("drops a listener flooding pong frames", async () => {
		const port = await startServer();
		const client = await connect(port);

		for (let pong = 0; pong < 2000; pong++) client.pong();

		await expect(closesWithin(client, 2000)).resolves.toBe(true);
	});

	it("still answers an occasional ping from a listener", async () => {
		const port = await startServer();
		const client = await connect(port);

		client.ping("hello");
		const [payload] = await once(client, "pong");

		expect(payload.toString()).toBe("hello");
	});

	it("disconnects a listener that floods control messages and keeps others", async () => {
		const port = await startServer();
		const flooder = await connect(port);
		const bystander = await connect(port);
		const closed = once(flooder, "close");
		for (let i = 0; i < 1000; i++) {
			flooder.send(JSON.stringify({ type: "clock_sync_request" }));
		}
		const [code] = await closed;
		expect(code).toBe(1008);
		expect(bystander.readyState).toBe(WebSocket.OPEN);
	});

	it("coalesces stream list broadcasts caused by listener churn", async () => {
		const port = await startServer();
		await createChannel(port);
		const churner = await connect(port);
		const bystander = await connect(port);
		const received = countStreamsMessages(bystander);
		for (let i = 0; i < 15; i++) {
			churner.send(JSON.stringify({ type: "subscribe", channelId: "main" }));
			churner.send(JSON.stringify({ type: "unsubscribe" }));
		}
		await delay(400);
		expect(received.count).toBeGreaterThan(0);
		expect(received.count).toBeLessThanOrEqual(3);
	});

	it("closes raw connections that never send a byte", async () => {
		const port = await startServer({ initialByteTimeoutMs: 100 });
		const socket = net.connect(port, "127.0.0.1");
		await once(socket, "connect");
		const started = Date.now();
		await once(socket, "close");
		expect(Date.now() - started).toBeLessThan(2000);
	});

	it("reaps listeners that never answer a ping", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		const port = await startServer();
		const silent = await connect(port, { autoPong: false });
		const silentClosed = once(silent, "close");
		await advancePingRounds(5);
		await silentClosed;
	});

	it("keeps listeners that answer pings", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		const port = await startServer();
		const responsive = await connect(port);
		await advancePingRounds(10);
		expect(responsive.readyState).toBe(WebSocket.OPEN);
		const response = await fetch(`http://127.0.0.1:${port}/api/host/perf`, {
			headers: { "x-control-token": TOKEN },
		});
		const perf = (await response.json()) as {
			resources: { trackedClients: number };
		};
		expect(perf.resources.trackedClients).toBe(1);
	});

	it("still confirms a channel switch to a listener that is falling behind", async () => {
		const port = await startServer();
		await createChannel(port);
		const listener = await connectAfterGreeting(port);
		const received: string[] = [];
		listener.on("message", (data, isBinary) => {
			if (!isBinary) received.push(JSON.parse(data.toString()).type);
		});
		vi.spyOn(WebSocket.prototype, "bufferedAmount", "get").mockReturnValue(
			WS_BACKPRESSURE_SOFT_LIMIT_BYTES + 1,
		);
		const subscribed = new Promise<void>((resolve) => {
			listener.on("message", (data, isBinary) => {
				if (isBinary) return;
				if (JSON.parse(data.toString()).type === "subscribed") resolve();
			});
		});
		listener.send(JSON.stringify({ type: "subscribe", channelId: "main" }));
		await subscribed;
		await delay(250);
		expect(received).toEqual(["subscribed"]);
	});
});

describe("pipelined requests", () => {
	function sendAndWaitForDrop(port: number, requests: string) {
		const socket = net.connect(port, "127.0.0.1");
		socket.on("error", () => undefined);
		const dropped = new Promise((resolve) => {
			socket.once("close", () => resolve(true));
		});
		socket.once("connect", () => socket.write(requests));
		return Promise.race([dropped, delay(1000).then(() => false)]).finally(() =>
			socket.destroy(),
		);
	}

	it("counts requests with an Expect header Node would answer itself", async () => {
		const port = await startServer();
		const request = `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nExpect: x\r\n\r\n`;

		const wasDropped = await sendAndWaitForDrop(port, request.repeat(500));

		expect(wasDropped).toBe(true);
	});

	it.runIf(process.platform === "linux")(
		"closes the files of requests queued on a socket that disconnected",
		async () => {
			const rendererDirectory = fs.mkdtempSync(
				path.join(os.tmpdir(), "discofish-renderer-"),
			);
			fs.writeFileSync(path.join(rendererDirectory, "index.html"), "<html>");
			fs.writeFileSync(
				path.join(rendererDirectory, "big.js"),
				Buffer.alloc(4 * 1024 * 1024),
			);
			const port = await startServer({ rendererDirectory });
			const openFiles = () => fs.readdirSync("/proc/self/fd").length;
			const before = openFiles();
			const request = `GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`;

			for (let visit = 0; visit < 20; visit++) {
				const socket = net.connect(port, "127.0.0.1");
				socket.on("error", () => undefined);
				await once(socket, "connect");
				socket.write(request.repeat(16));
				await delay(10);
				socket.destroy();
			}
			await delay(500);

			expect(openFiles()).toBeLessThan(before + 20);
		},
	);

	it("drops a socket piling up pipelined requests", async () => {
		const port = await startServer();
		const request = `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`;

		const wasDropped = await sendAndWaitForDrop(port, request.repeat(500));

		expect(wasDropped).toBe(true);
	});

	it("still serves a client sending a few requests at once", async () => {
		const port = await startServer();
		const socket = net.connect(port, "127.0.0.1");
		await once(socket, "connect");
		const request = `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`;
		const requestCount = 8;
		let responses = 0;
		const allAnswered = new Promise<void>((resolve) => {
			socket.on("data", (data) => {
				responses += data.toString("latin1").split("HTTP/1.1 ").length - 1;
				if (responses === requestCount) resolve();
			});
		});

		socket.write(request.repeat(requestCount));
		await Promise.race([allAnswered, delay(2000)]);
		socket.destroy();

		expect(responses).toBe(requestCount);
	});
});

describe("requests held across sockets", () => {
	const rendererDirectories: string[] = [];

	afterEach(() => {
		for (const directory of rendererDirectories.splice(0)) {
			fs.rmSync(directory, { recursive: true, force: true });
		}
	});

	async function startLimitedApp(maxUnfinishedRequests: number) {
		const rendererDirectory = fs.mkdtempSync(
			path.join(os.tmpdir(), "discofish-held-"),
		);
		rendererDirectories.push(rendererDirectory);
		fs.writeFileSync(path.join(rendererDirectory, "index.html"), "<html>");
		fs.writeFileSync(
			path.join(rendererDirectory, "big.js"),
			Buffer.alloc(64 * 1024 * 1024),
		);
		const { app } = createHttpApp({
			controlToken: TOKEN,
			devOrigins: [],
			rendererDirectory,
			hostRoutes: [express.Router()],
			maxUnfinishedRequests,
		});
		const plain = http.createServer(app);
		await new Promise<void>((resolve) => plain.listen(0, "127.0.0.1", resolve));
		const { port } = plain.address() as net.AddressInfo;
		return { plain, port };
	}

	// Each socket holds a large response it never reads, and the rest queue behind.
	async function holdRequests(port: number, count: number) {
		const socket = net.connect(port, "127.0.0.1");
		socket.on("error", () => undefined);
		const closed = new Promise<boolean>((resolve) => {
			socket.once("close", () => resolve(true));
		});
		await once(socket, "connect");
		socket.pause();
		const request = `GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`;
		socket.write(request.repeat(count));
		await delay(50);
		return { socket, closed };
	}

	const wasDropped = (closed: Promise<boolean>) =>
		Promise.race([closed, delay(300).then(() => false)]);

	it("drops a socket once too many requests are held across the host", async () => {
		const { plain, port } = await startLimitedApp(20);
		const first = await holdRequests(port, 16);
		const second = await holdRequests(port, 16);

		const results = await Promise.all([
			wasDropped(first.closed),
			wasDropped(second.closed),
		]);
		first.socket.destroy();
		second.socket.destroy();
		plain.closeAllConnections();
		plain.close();

		expect(results).toEqual([false, true]);
	});

	it("still answers the host's control token with the allowance full", async () => {
		const { plain, port } = await startLimitedApp(20);
		const first = await holdRequests(port, 16);
		const second = await holdRequests(port, 4);

		const control = await holdRequests(port, 0);
		const answer = once(control.socket, "data");
		control.socket.resume();
		control.socket.write(
			`GET /api/host/none HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nx-control-token: ${TOKEN}\r\n\r\n`,
		);
		const replied = await Promise.race([
			answer.then(() => true),
			control.closed.then(() => false),
		]);
		for (const { socket } of [first, second, control]) socket.destroy();
		plain.closeAllConnections();
		plain.close();

		expect(replied).toBe(true);
	});

	it("frees the allowance when a holding socket goes away", async () => {
		const { plain, port } = await startLimitedApp(20);
		const first = await holdRequests(port, 16);
		first.socket.destroy();
		await delay(50);

		const second = await holdRequests(port, 16);
		const result = await wasDropped(second.closed);
		second.socket.destroy();
		plain.closeAllConnections();
		plain.close();

		expect(result).toBe(false);
	});
});
