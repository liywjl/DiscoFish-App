// @vitest-environment node
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import tls from "node:tls";
import { describe, expect, it } from "vitest";
import {
	configureRequestLimits,
	createRequestAllowance,
} from "./request-limits";

describe("createRequestAllowance", () => {
	const lanPeer = { address: "192.168.1.50", isControl: false };
	const otherPeer = { address: "192.168.1.51", isControl: false };
	const localPage = { address: "127.0.0.1", isControl: false };

	function fill(
		allowance: ReturnType<typeof createRequestAllowance>,
		peer: typeof lanPeer,
		count: number,
	) {
		for (let request = 0; request < count; request++) allowance.admit(peer);
	}

	it("stops one peer from using up the allowance", () => {
		const allowance = createRequestAllowance({ perAddress: 3, overall: 10 });
		fill(allowance, lanPeer, 3);

		expect(allowance.admit(lanPeer)).toBe(false);
		expect(allowance.admit(otherPeer)).toBe(true);
	});

	it("stops many peers from passing the overall limit", () => {
		const allowance = createRequestAllowance({ perAddress: 3, overall: 4 });
		fill(allowance, lanPeer, 3);
		fill(allowance, otherPeer, 1);

		expect(allowance.admit({ address: "192.168.1.52", isControl: false })).toBe(
			false,
		);
	});

	it("keeps room for the host's own window however full the network side is", () => {
		const allowance = createRequestAllowance({ perAddress: 3, overall: 4 });
		fill(allowance, lanPeer, 3);
		fill(allowance, otherPeer, 1);

		expect(allowance.admit(localPage)).toBe(true);
	});

	it("always admits the token holder", () => {
		const allowance = createRequestAllowance({ perAddress: 1, overall: 1 });
		fill(allowance, localPage, 1);
		fill(allowance, lanPeer, 1);

		expect(allowance.admit({ ...localPage, isControl: true })).toBe(true);
	});

	it("gives room back as requests finish", () => {
		const allowance = createRequestAllowance({ perAddress: 1, overall: 10 });
		fill(allowance, lanPeer, 1);
		expect(allowance.admit(lanPeer)).toBe(false);

		allowance.release(lanPeer.address, 1);

		expect(allowance.admit(lanPeer)).toBe(true);
	});
});

describe("configureRequestLimits", () => {
	it("keeps only a browser's worth of a request's headers", async () => {
		let kept = 0;
		const handler: http.RequestListener = (request, response) => {
			kept = request.rawHeaders.length / 2;
			response.end();
		};
		const server = http.createServer(handler);
		configureRequestLimits(server, handler);
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		const { port } = server.address() as AddressInfo;
		const headers = Array.from(
			{ length: 500 },
			(_, index) => `x-${index}: 1\r\n`,
		).join("");
		const socket = net.connect(port, "127.0.0.1");

		socket.write(`GET / HTTP/1.1\r\nHost: a\r\n${headers}\r\n`);
		await new Promise((resolve) => socket.once("data", resolve));
		socket.destroy();
		server.close();

		expect(kept).toBeLessThanOrEqual(64);
	});

	it("gives up on headers that never finish well before Node's default", () => {
		const server = http.createServer();
		configureRequestLimits(server, () => undefined);

		expect(server.headersTimeout).toBeLessThan(60_000);
	});
});

describe("sockets still sending their first request's headers", () => {
	const answerAtOnce: http.RequestListener = (_request, response) => {
		response.end("ok");
	};

	async function startServer(
		maxPendingHandshakes: number,
		handler = answerAtOnce,
	) {
		const server = http.createServer(handler);
		configureRequestLimits(server, handler, { maxPendingHandshakes });
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		const { port } = server.address() as AddressInfo;
		return { server, port };
	}

	async function connectWithPartialHeaders(port: number) {
		const socket = net.connect(port, "127.0.0.1");
		socket.on("error", () => undefined);
		const closed = new Promise<boolean>((resolve) => {
			socket.once("close", () => resolve(true));
		});
		await new Promise((resolve) => socket.once("connect", resolve));
		socket.write("GET / HTTP/1.1\r\nHost: a\r\nx-partial: 1\r\n");
		await new Promise((resolve) => setTimeout(resolve, 20));
		return { socket, closed };
	}

	const wasDropped = (closed: Promise<boolean>) =>
		Promise.race([
			closed,
			new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 200)),
		]);

	it("drops one past the limit", async () => {
		const { server, port } = await startServer(2);
		const held = [
			await connectWithPartialHeaders(port),
			await connectWithPartialHeaders(port),
		];

		const third = await connectWithPartialHeaders(port);
		const dropped = await wasDropped(third.closed);
		for (const { socket } of [...held, third]) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(dropped).toBe(true);
	});

	it("stops counting one once its headers finish", async () => {
		let received: () => void = () => undefined;
		const requestReceived = new Promise<void>((resolve) => {
			received = resolve;
		});
		const neverAnswer: http.RequestListener = () => received();
		const { server, port } = await startServer(1, neverAnswer);
		const first = await connectWithPartialHeaders(port);
		first.socket.write("\r\n");
		await requestReceived;

		const second = await connectWithPartialHeaders(port);
		const dropped = await wasDropped(second.closed);
		for (const { socket } of [first, second]) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(dropped).toBe(false);
	});

	it("counts one again while it sends its next request's headers", async () => {
		const { server, port } = await startServer(1);
		const first = await connectWithPartialHeaders(port);
		const answered = new Promise((resolve) =>
			first.socket.once("data", resolve),
		);
		first.socket.write("\r\n");
		await answered;
		first.socket.write("GET / HTTP/1.1\r\nHost: a\r\nx-partial: 2\r\n");
		await new Promise((resolve) => setTimeout(resolve, 20));

		const second = await connectWithPartialHeaders(port);
		const dropped = await wasDropped(second.closed);
		for (const { socket } of [first, second]) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(dropped).toBe(true);
	});

	it("gives the room back when one goes away", async () => {
		const { server, port } = await startServer(1);
		const first = await connectWithPartialHeaders(port);
		first.socket.destroy();
		await first.closed;
		await new Promise((resolve) => setTimeout(resolve, 20));

		const second = await connectWithPartialHeaders(port);
		const dropped = await wasDropped(second.closed);
		second.socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(dropped).toBe(false);
	});
});

describe("sockets still in a TLS handshake", () => {
	async function startTlsServer(
		maxPendingHandshakes: number,
		handler: http.RequestListener = (_request, response) => {
			response.end("ok");
		},
	) {
		const selfsigned = await import("selfsigned");
		const pems = await new Promise<{ private: string; cert: string }>(
			(resolve, reject) => {
				selfsigned.generate(
					[{ name: "commonName", value: "test" }],
					{ days: 1, keySize: 2048 },
					(error, result) => (error ? reject(error) : resolve(result)),
				);
			},
		);
		const server = https.createServer(
			{ key: pems.private, cert: pems.cert },
			handler,
		);
		configureRequestLimits(server, handler, {
			maxPendingHandshakes,
			connectionEvent: "secureConnection",
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		return { server, port: (server.address() as AddressInfo).port };
	}

	async function stallHandshake(port: number) {
		const socket = net.connect(port, "127.0.0.1");
		socket.on("error", () => undefined);
		const closed = new Promise<boolean>((resolve) => {
			socket.once("close", () => resolve(true));
		});
		await new Promise((resolve) => socket.once("connect", resolve));
		socket.write(Buffer.from([0x16, 0x03, 0x01]));
		await new Promise((resolve) => setTimeout(resolve, 20));
		return { socket, closed };
	}

	const wasDropped = (closed: Promise<boolean>) =>
		Promise.race([
			closed,
			new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 200)),
		]);

	it("drops one past the limit", async () => {
		const { server, port } = await startTlsServer(2);
		const held = [await stallHandshake(port), await stallHandshake(port)];

		const third = await stallHandshake(port);
		const dropped = await wasDropped(third.closed);
		for (const { socket } of [...held, third]) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(dropped).toBe(true);
	});

	async function finishHandshake(port: number) {
		const socket = tls.connect({
			port,
			host: "127.0.0.1",
			rejectUnauthorized: false,
		});
		socket.on("error", () => undefined);
		const untilClosed = new Promise((resolve) => socket.once("close", resolve));
		await Promise.race([
			new Promise((resolve) => socket.once("secureConnect", resolve)),
			untilClosed,
		]);
		if (socket.destroyed) return socket;
		socket.write("GET / HTTP/1.1\r\nHost: a\r\n\r\n");
		await Promise.race([
			new Promise((resolve) => socket.once("data", resolve)),
			untilClosed,
		]);
		return socket;
	}

	it("isn't fooled by finished handshakes among stalled ones", async () => {
		const limit = 3;
		const { server, port } = await startTlsServer(limit);
		const stalled = [];
		for (let round = 0; round < 12; round++) {
			stalled.push(await stallHandshake(port));
			const client = await finishHandshake(port);
			client.destroy();
			await new Promise((resolve) => setTimeout(resolve, 20));
		}

		const results = await Promise.all(
			stalled.map(({ closed }) => wasDropped(closed)),
		);
		const stillHeld = results.filter((dropped) => !dropped).length;
		for (const { socket } of stalled) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(stillHeld).toBeLessThanOrEqual(limit);
	});

	it("doesn't hold finished handshakes against later clients", async () => {
		let requests = 0;
		const { server, port } = await startTlsServer(1, () => {
			requests++;
		});
		const clients: tls.TLSSocket[] = [];
		for (let client = 0; client < 4; client++) {
			const socket = tls.connect({
				port,
				host: "127.0.0.1",
				rejectUnauthorized: false,
			});
			socket.on("error", () => undefined);
			clients.push(socket);
			await new Promise((resolve) => socket.once("secureConnect", resolve));
			socket.write("GET / HTTP/1.1\r\nHost: a\r\n\r\n");
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		for (const socket of clients) socket.destroy();
		server.closeAllConnections();
		server.close();

		expect(requests).toBe(4);
	});
});
