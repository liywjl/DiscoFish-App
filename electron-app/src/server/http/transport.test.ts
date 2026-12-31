// @vitest-environment node
import http from "node:http";
import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureRequestLimits } from "./request-limits";
import { createTransport, type Transport } from "./transport";

let transport: Transport | undefined;

afterEach(async () => {
	await transport?.close();
	transport = undefined;
});

describe("createTransport", () => {
	it("closes a connection that sends one byte and then stalls", async () => {
		const app: http.RequestListener = (_req, res) => res.end();
		const shortTimeouts = {
			headersTimeout: 100,
			requestTimeout: 100,
			connectionsCheckingInterval: 50,
		};
		transport = createTransport({
			app,
			httpServer: http.createServer(shortTimeouts, app),
			handleUpgrade: () => undefined,
			port: 0,
			listenHost: "127.0.0.1",
			platform: "linux",
			initialByteTimeoutMs: 60_000,
			onPortInUse: () => undefined,
		});
		const port = await transport.listen();

		const client = net.connect(port, "127.0.0.1");
		const closed = vi.fn();
		client.on("close", closed);
		client.on("error", () => undefined);
		client.resume();
		client.write("G");

		await vi.waitFor(() => expect(closed).toHaveBeenCalled(), {
			timeout: 2000,
		});
		client.destroy();
	});
});

function answer(port: number, request: string) {
	const socket = net.connect(port, "127.0.0.1");
	socket.on("error", () => undefined);
	socket.write(request);
	return {
		socket,
		reply: new Promise<string>((resolve) => {
			socket.once("data", (chunk: Buffer) => resolve(chunk.toString()));
			socket.once("close", () => resolve("closed"));
		}),
	};
}

// Tunnels reach the server over loopback like the host's window, and anyone with
// their code can open thousands, so they dial a port of their own.
it("keeps the host's window reachable however many tunnels hold unfinished headers", async () => {
	const answerAtOnce: http.RequestListener = (_request, response) => {
		response.end("ok");
	};
	const server = http.createServer(answerAtOnce);
	const transport = createTransport({
		app: answerAtOnce,
		httpServer: server,
		handleUpgrade: (_request, socket) => socket.destroy(),
		port: 0,
		listenHost: "127.0.0.1",
		platform: process.platform,
		initialByteTimeoutMs: 5000,
		onPortInUse: () => undefined,
	});
	configureRequestLimits(server, answerAtOnce, {
		maxPendingHandshakes: 1,
		isTunnelled: (socket) => socket.localPort === transport.tunnelPort(),
	});
	const port = await transport.listen();
	const tunnelPort = transport.tunnelPort() ?? port;

	const tunnels = [1, 2].map(() =>
		answer(tunnelPort, "GET / HTTP/1.1\r\nHost: a\r\nx-partial: 1\r\n"),
	);
	await new Promise((resolve) => setTimeout(resolve, 50));
	const hostWindow = answer(
		port,
		"GET /host HTTP/1.1\r\nHost: localhost\r\n\r\n",
	);
	const windowReply = await hostWindow.reply;
	const secondTunnel = await Promise.race([
		tunnels[1].reply,
		new Promise((resolve) => setTimeout(() => resolve("held"), 200)),
	]);
	for (const { socket } of [...tunnels, hostWindow]) socket.destroy();
	await transport.close();

	expect(tunnelPort).not.toBe(port);
	expect(windowReply).toMatch(/^HTTP\/1\.1 200/);
	expect(secondTunnel).toBe("closed");
});
