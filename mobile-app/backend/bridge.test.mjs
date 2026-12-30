import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { Duplex } from "node:stream";
import test from "node:test";
import HyperDHT from "hyperdht";
import WebSocket, { WebSocketServer } from "ws";
import z32 from "z32";
import {
	decodePairingCode,
	MAX_BRIDGE_CONNECTIONS,
	startBridge,
} from "./bridge.mjs";

const require = createRequire(import.meta.url);
const createTestnet = require("hyperdht/testnet");
const code = z32.encode(HyperDHT.keyPair().publicKey);

test("rejects invalid codes before allocating a DHT", async () => {
	for (const invalid of ["", "abc", "https://example.com", "0".repeat(52)]) {
		assert.throws(() => decodePairingCode(invalid), /Invalid pairing code/);
		await assert.rejects(
			startBridge(invalid, {
				net,
				createDht: () => assert.fail("must not allocate a DHT"),
			}),
			/Invalid pairing code/,
		);
	}
});

test("releases the DHT after a loopback listen failure", async () => {
	let destroyed = false;
	const server = new EventEmitter();
	server.listen = () =>
		queueMicrotask(() => server.emit("error", new Error("bind failed")));
	await assert.rejects(
		startBridge(code, {
			net: { createServer: () => server },
			createDht: () => ({
				destroy: async () => {
					destroyed = true;
				},
			}),
			onDiagnostic: () => {
				throw new Error("diagnostic sink failed");
			},
		}),
		/bind failed/,
	);
	assert.equal(destroyed, true);
});

async function waitUntil(predicate) {
	const deadline = Date.now() + 5000;
	while (!predicate()) {
		if (Date.now() > deadline) assert.fail("condition was not reached in time");
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

function openLocalSocket(port) {
	const socket = net.connect(port, "127.0.0.1");
	socket.on("error", () => {});
	return socket;
}

function fakeHostTunnel() {
	const remote = new Duplex({
		read() {},
		write(_chunk, _encoding, callback) {
			callback();
		},
	});
	return {
		remote,
		createDht: () => ({
			connect: () => {
				setImmediate(() => remote.emit("open"));
				return remote;
			},
			destroy: async () => {},
		}),
	};
}

async function sendMegabytes(remote, megabytes) {
	const chunk = Buffer.alloc(1024 * 1024);
	for (let sent = 0; sent < megabytes && !remote.destroyed; sent++) {
		remote.push(chunk);
		await new Promise((resolve) => setTimeout(resolve, 2));
	}
}

test("closes a tunnel whose page stopped reading while the host keeps sending", {
	timeout: 10000,
}, async (t) => {
	const { remote, createDht } = fakeHostTunnel();
	const bridge = await startBridge(code, { net, createDht });
	t.after(() => bridge.close());
	const page = openLocalSocket(bridge.port);
	t.after(() => page.destroy());
	page.pause();
	await once(page, "connect");
	await new Promise((resolve) => setTimeout(resolve, 50));

	await sendMegabytes(remote, 256);

	await waitUntil(() => remote.destroyed);
});

test("keeps a tunnel open when the page reads a fast host", {
	timeout: 10000,
}, async (t) => {
	const { remote, createDht } = fakeHostTunnel();
	const bridge = await startBridge(code, { net, createDht });
	t.after(() => bridge.close());
	const page = openLocalSocket(bridge.port);
	t.after(() => page.destroy());
	let received = 0;
	page.on("data", (data) => {
		received += data.length;
	});
	await once(page, "connect");
	await new Promise((resolve) => setTimeout(resolve, 50));

	await sendMegabytes(remote, 64);
	await waitUntil(() => received === 64 * 1024 * 1024);

	assert.equal(remote.destroyed, false);
});

test("refuses loopback connections beyond the tunnel cap until one closes", {
	timeout: 10000,
}, async (t) => {
	const remotes = [];
	const events = [];
	const bridge = await startBridge(code, {
		net,
		onDiagnostic: (name, values) => events.push({ name, values }),
		createDht: () => ({
			connect: () => {
				const remote = new Duplex({
					read() {},
					write(_chunk, _encoding, callback) {
						callback();
					},
				});
				remotes.push(remote);
				return remote;
			},
			destroy: async () => {},
		}),
	});
	t.after(() => bridge.close());

	const accepted = [];
	for (let index = 0; index < MAX_BRIDGE_CONNECTIONS; index++) {
		accepted.push(openLocalSocket(bridge.port));
	}
	t.after(() => {
		for (const socket of accepted) socket.destroy();
	});
	await waitUntil(() => remotes.length === MAX_BRIDGE_CONNECTIONS);

	const overflow = openLocalSocket(bridge.port);
	await once(overflow, "close");
	assert.equal(remotes.length, MAX_BRIDGE_CONNECTIONS);
	assert.ok(accepted.every((socket) => !socket.destroyed));
	assert.deepEqual(
		events.filter((event) => event.name === "bridge.refused"),
		[
			{
				name: "bridge.refused",
				values: { connections: MAX_BRIDGE_CONNECTIONS },
			},
		],
	);

	accepted[0].destroy();
	await waitUntil(() => remotes[0].destroyed);
	const replacement = openLocalSocket(bridge.port);
	accepted.push(replacement);
	await waitUntil(() => remotes.length === MAX_BRIDGE_CONNECTIONS + 1);
	assert.equal(replacement.destroyed, false);
});

test("passes HTTP and binary WebSocket traffic over a private DHT and closes live tunnels", {
	timeout: 20000,
}, async (t) => {
	const testnet = await createTestnet(3);
	t.after(() => testnet.destroy());
	const httpServer = http.createServer((_request, response) =>
		response.end("synthetic listener"),
	);
	httpServer.listen(0, "127.0.0.1");
	await once(httpServer, "listening");
	const webSockets = new WebSocketServer({ server: httpServer });
	webSockets.on("connection", (socket) =>
		socket.on("message", (data, binary) => socket.send(data, { binary })),
	);
	t.after(() => {
		for (const socket of webSockets.clients) socket.terminate();
		webSockets.close();
		httpServer.closeAllConnections();
		httpServer.close();
	});
	const host = testnet.createNode({ firewalled: false });
	const server = host.createServer((remote) => {
		const local = net.connect(httpServer.address().port, "127.0.0.1");
		const close = () => {
			local.destroy();
			remote.destroy();
		};
		local.on("error", close);
		remote.on("error", close);
		local.on("close", close);
		remote.on("close", close);
		local.pipe(remote).pipe(local);
	});
	const keyPair = HyperDHT.keyPair();
	await server.listen(keyPair);
	const events = [];
	const bridge = await startBridge(z32.encode(keyPair.publicKey), {
		net,
		createDht: () => testnet.createNode({ firewalled: false }),
		onDiagnostic: (name, values) => events.push({ name, values }),
	});
	t.after(() => bridge.close());
	const origin = `http://127.0.0.1:${bridge.port}`;
	const response = await fetch(origin, {
		signal: AbortSignal.timeout(5000),
		headers: { connection: "close" },
	});
	assert.equal(await response.text(), "synthetic listener");
	for (let cycle = 0; cycle < 3; cycle++) {
		const socket = new WebSocket(origin.replace("http:", "ws:"));
		t.after(() => socket.terminate());
		await once(socket, "open");
		const message = once(socket, "message");
		socket.send(Buffer.from([0, 255, 1, cycle]));
		const [data, binary] = await message;
		assert.equal(binary, true);
		assert.deepEqual(data, Buffer.from([0, 255, 1, cycle]));
		if (cycle < 2) {
			const closed = once(socket, "close");
			socket.close();
			await closed;
		} else {
			const closed = once(socket, "close");
			await Promise.all([bridge.close(), bridge.close()]);
			await closed;
		}
	}
	assert.ok(events.some((event) => event.name === "bridge.closed"));
	assert.equal(events.at(-1).values.connections, 0);
	assert.ok(!JSON.stringify(events).includes(z32.encode(keyPair.publicKey)));
});

// A host allows one randomised holepunch per 20s, so a phone on a carrier NAT
// joining just after another is told to try later.
test("dials again while the host asks it to try later", {
	timeout: 20000,
}, async (t) => {
	let dials = 0;
	const bridge = await startBridge(code, {
		net,
		createDht: () => ({
			connect: () => {
				dials++;
				const remote = new Duplex({
					read() {},
					write(_chunk, _encoding, callback) {
						this.push("ok");
						callback();
					},
				});
				setImmediate(() => {
					if (dials === 1) {
						remote.destroy(
							Object.assign(new Error("aborted"), {
								code: "HOLEPUNCH_ABORTED",
							}),
						);
					} else {
						remote.emit("open");
					}
				});
				return remote;
			},
			destroy: async () => {},
		}),
	});
	t.after(() => bridge.close());
	const local = openLocalSocket(bridge.port);
	t.after(() => local.destroy());
	local.write("GET / HTTP/1.1\r\n\r\n");
	const [reply] = await once(local, "data");
	assert.equal(reply.toString(), "ok");
	assert.equal(dials, 2);
});

// Behind a carrier NAT every tunnel needs a holepunch, and HyperDHT allows one
// such punch per 20s, so the page's second request would fail without this.
test("lets later tunnels reuse the path the first one punched", {
	timeout: 20000,
}, async (t) => {
	const testnet = await createTestnet(3);
	t.after(() => testnet.destroy());
	const host = testnet.createNode();
	const server = host.createServer({ reusableSocket: true }, (remote) => {
		remote.on("error", () => {});
		remote.end(
			"HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok",
		);
	});
	const keyPair = HyperDHT.keyPair();
	await server.listen(keyPair);
	let phone;
	const bridge = await startBridge(z32.encode(keyPair.publicKey), {
		net,
		createDht: () => {
			phone = testnet.createNode();
			return phone;
		},
	});
	t.after(() => bridge.close());
	const response = await fetch(`http://127.0.0.1:${bridge.port}`, {
		signal: AbortSignal.timeout(5000),
	});
	assert.equal(await response.text(), "ok");
	assert.ok(phone._socketPool.routes.get(keyPair.publicKey));
});

// A host from before paths were reused needs a fresh holepunch for every page
// request, so waiting 20s for each one held the page's audio back for minutes.
test("stops waiting its turn once the host shows it won't reuse the path", {
	timeout: 20000,
}, async (t) => {
	let dials = 0;
	const bridge = await startBridge(code, {
		net,
		createDht: () => ({
			connect: () => {
				dials++;
				const remote = new Duplex({
					read() {},
					write(_chunk, _encoding, callback) {
						this.push("ok");
						callback();
					},
				});
				setImmediate(() => {
					if (dials === 1) {
						remote.emit("open");
					} else {
						remote.destroy(
							Object.assign(new Error("aborted"), {
								code: "HOLEPUNCH_ABORTED",
							}),
						);
					}
				});
				return remote;
			},
			destroy: async () => {},
		}),
	});
	t.after(() => bridge.close());
	const page = openLocalSocket(bridge.port);
	t.after(() => page.destroy());
	page.write("GET / HTTP/1.1\r\n\r\n");
	await once(page, "data");

	const stylesheet = openLocalSocket(bridge.port);
	t.after(() => stylesheet.destroy());
	const closed = new Promise((resolve) => {
		stylesheet.on("error", () => {});
		stylesheet.on("close", () => resolve("closed"));
	});
	stylesheet.write("GET /style.css HTTP/1.1\r\n\r\n");
	const stillWaiting = new Promise((resolve) =>
		setTimeout(() => resolve("still waiting"), 3000),
	);
	assert.equal(await Promise.race([closed, stillWaiting]), "closed");
	assert.equal(dials, 2);
});

// The host ends a page's kept-alive request while the page still holds the
// socket. A reset would make the phone forget the path it punched.
test("closes a tunnel the host has finished with, keeping the path", {
	timeout: 20000,
}, async (t) => {
	const testnet = await createTestnet(3);
	t.after(() => testnet.destroy());
	const host = testnet.createNode();
	let hostClosed;
	const server = host.createServer({ reusableSocket: true }, (remote) => {
		hostClosed = once(remote, "close").then(() => true);
		remote.on("error", () => {});
		remote.once("data", () => remote.end("ok"));
	});
	const keyPair = HyperDHT.keyPair();
	await server.listen(keyPair);
	let phone;
	const bridge = await startBridge(z32.encode(keyPair.publicKey), {
		net,
		createDht: () => {
			phone = testnet.createNode();
			return phone;
		},
	});
	t.after(() => bridge.close());
	// A WebView closes an idle kept-alive socket in its own time.
	const page = net.connect({
		port: bridge.port,
		host: "127.0.0.1",
		allowHalfOpen: true,
	});
	t.after(() => page.destroy());
	page.on("error", () => {});
	page.resume();
	page.write("request");
	await once(page, "end");

	const closed = await Promise.race([
		hostClosed,
		new Promise((resolve) => setTimeout(() => resolve(false), 2000)),
	]);
	assert.ok(closed, "the bridge left the finished tunnel open");
	assert.ok(phone._socketPool.routes.get(keyPair.publicKey));
});

// A host with a public address is dialled straight from the phone's main DHT
// socket. HyperDHT's retry over a reused path on that socket throws past its own
// error handling when the host doesn't answer, which would end the whole bridge.
test("survives a host on a public address that stops answering", {
	timeout: 30000,
}, async (t) => {
	const testnet = await createTestnet(3);
	t.after(() => testnet.destroy());
	const host = testnet.createNode();
	let isQuiet = false;
	const server = host.createServer(
		{ reusableSocket: true, firewall: () => isQuiet && new Promise(() => {}) },
		(remote) => {
			remote.on("error", () => {});
			remote.on("data", (data) => remote.write(data));
		},
	);
	const keyPair = HyperDHT.keyPair();
	await server.listen(keyPair);
	const rejections = [];
	const onRejection = (error) => rejections.push(error);
	process.on("unhandledRejection", onRejection);
	t.after(() => process.off("unhandledRejection", onRejection));
	const bridge = await startBridge(z32.encode(keyPair.publicKey), {
		net,
		createDht: () => testnet.createNode(),
	});
	t.after(() => bridge.close());
	const listening = net.connect(bridge.port, "127.0.0.1");
	t.after(() => listening.destroy());
	listening.on("error", () => {});
	listening.write("listen");
	await once(listening, "data");

	isQuiet = true;
	const late = net.connect(bridge.port, "127.0.0.1");
	late.on("error", () => {});
	late.write("request");
	await new Promise((resolve) => setTimeout(resolve, 8000));
	late.destroy();

	assert.deepEqual(
		rejections.map((error) => error.code),
		[],
	);
});
