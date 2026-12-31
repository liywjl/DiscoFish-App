import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { HelperFrameKind } from "@discofish/protocol";
import { OpusDecoder } from "opus-decoder";
import WebSocket from "ws";
import { startBridge } from "../../mobile-app/worklet/bridge.mjs";
import { IrohDevProcess } from "./adapter.mjs";

const require = createRequire(import.meta.url);
const {
	createAudioServer,
} = require("../../electron-app/dist/main/server/audio-server.js");
const {
	P2PManager,
} = require("../../electron-app/dist/main/main/remote-access/p2p.js");
const {
	decodeTimelineAudioPacket,
} = require("../../electron-app/dist/main/shared/timeline-protocol.js");
const DHT = require("hyperdht");
const {
	unpackOpusFrames,
} = require("../../electron-app/dist/main/shared/opus-frames.js");

async function freePort() {
	const socket = net.createServer();
	socket.listen(0, "127.0.0.1");
	await once(socket, "listening");
	const port = socket.address().port;
	await new Promise((resolve) => socket.close(resolve));
	return port;
}
async function audio(port, codecs) {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	let timer;
	const packet = new Promise((resolve, reject) => {
		timer = setTimeout(() => reject(new Error("No audio")), 5000);
		socket.on("error", reject);
		socket.on("message", (bytes, binary) => {
			if (binary) resolve(decodeTimelineAudioPacket(bytes));
		});
	});
	try {
		await once(socket, "open");
		socket.send(
			JSON.stringify({ type: "subscribe", channelId: "test", codecs }),
		);
		return await packet;
	} finally {
		clearTimeout(timer);
		socket.terminate();
	}
}

test("Iroh and installed-mobile HyperDHT bridge share unchanged HTTP/audio and authorization", {
	timeout: 30000,
}, async (t) => {
	const port = await freePort();
	const server = createAudioServer({
		port,
		rendererDirectory: path.resolve("electron-app/.vite/renderer/main_window"),
		controlToken: "private-test-token",
	});
	t.after(() => server.close());
	const helper = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=private-test-token`,
	);
	await once(helper, "open");
	t.after(() => helper.terminate());
	helper.send(
		JSON.stringify({
			type: "register_stream",
			streamId: "app_1",
			appPid: 1,
			appName: "Test",
		}),
	);
	server.state.channels.set("test", {
		id: "test",
		name: "Test",
		inputs: [{ name: "Test", pid: 1, streamId: "app_1" }],
		clients: new Set(),
	});
	const samples = Buffer.alloc(8 + 960 * 2 * 4);
	samples.writeUInt32LE(HelperFrameKind.app, 0);
	samples.writeUInt32LE(1, 4);
	for (let frame = 0; frame < 960; frame++) {
		const value = Math.sin((frame * 2 * Math.PI * 440) / 48000) * 0.2;
		samples.writeFloatLE(value, 8 + frame * 8);
		samples.writeFloatLE(value, 12 + frame * 8);
	}
	const timer = setInterval(() => helper.send(samples), 20);
	t.after(() => clearInterval(timer));
	const directory = await mkdtemp(
		path.join(os.tmpdir(), "discofish-iroh-test-"),
	);
	t.after(() => rm(directory, { recursive: true, force: true }));
	const testnet = await require("hyperdht/testnet")(3);
	t.after(() => testnet.destroy());
	const legacyHost = new P2PManager({
		serverPort: port,
		configDir: directory,
		deps: {
			createDht: async () => testnet.createNode({ firewalled: false }),
			keyPairFromSeed: (seed) => DHT.keyPair(seed),
		},
	});
	t.after(() => legacyHost.destroy());
	const code = (await legacyHost.enableHost()).host.pairingCode;
	const legacy = await startBridge(code, {
		net,
		createDht: () => testnet.createNode({ firewalled: false }),
	});
	t.after(() => legacy.close());
	const host = new IrohDevProcess();
	const clients = new IrohDevProcess();
	t.after(() => clients.close());
	t.after(() => host.close());
	const relayOnly = process.env.DISCOFISH_TEST_RELAY === "1";
	const network = relayOnly ? "internet" : "loopback";
	const { ticket } = await host.request("host", { port, network });
	const client = await clients.client(ticket, { network, relayOnly });
	for (const clientPort of [legacy.port, client.port]) {
		assert.equal((await fetch(`http://127.0.0.1:${clientPort}/`)).status, 200);
		assert.equal(
			(await fetch(`http://127.0.0.1:${clientPort}/api/host/info`)).status,
			403,
		);
	}
	const packets = await Promise.all([
		audio(legacy.port, ["opus", "pcm"]),
		audio(client.port, ["opus", "pcm"]),
		audio(client.port),
	]);
	assert.deepEqual(
		packets.map((packet) => packet.metadata.codec ?? "pcm"),
		["opus", "opus", "pcm"],
	);
	for (const packet of packets) assert.ok(packet.metadata.frameCount > 0);
	for (const packet of packets.slice(0, 2)) {
		const decoder = new OpusDecoder({ sampleRate: 48000, channels: 2 });
		await decoder.ready;
		try {
			const decoded = decoder.decodeFrames(unpackOpusFrames(packet.audioData));
			assert.deepEqual(decoded.errors, []);
			assert.equal(decoded.samplesDecoded, packet.metadata.frameCount);
			assert.ok(decoded.channelData[0].every(Number.isFinite));
		} finally {
			decoder.free();
		}
	}
	const routes = await host.request("stats");
	assert.equal(routes.connectedPeers, 1);
	if (relayOnly) assert.equal(routes.relayedPeers, 1);
	await clients.close();
	await assert.rejects(fetch(`http://127.0.0.1:${client.port}/`));
	assert.equal((await fetch(`http://127.0.0.1:${legacy.port}/`)).status, 200);
});

test("invalid tickets are rejected and EOF closes active streams without an orphan", {
	timeout: 20000,
}, async (t) => {
	const echo = net.createServer({ allowHalfOpen: true }, (socket) => {
		let data = "";
		socket.on("data", (chunk) => {
			data += chunk;
		});
		socket.on("end", () => socket.end(`reply:${data}`));
	});
	echo.listen(0, "127.0.0.1");
	await once(echo, "listening");
	t.after(() => new Promise((resolve) => echo.close(resolve)));
	const host = new IrohDevProcess();
	const clients = new IrohDevProcess();
	t.after(() => host.close());
	t.after(() => clients.close());
	await assert.rejects(clients.client("bad"), /version/);
	await assert.rejects(clients.client("a".repeat(8193)), /8 KiB/);
	const { ticket } = await host.request("host", { port: echo.address().port });
	const client = await clients.client(ticket);
	const socket = net.connect(client.port, "127.0.0.1");
	let response = "";
	socket.on("data", (data) => {
		response += data;
	});
	socket.end("half-close");
	await once(socket, "close");
	assert.equal(response, "reply:half-close");
	const active = net.connect(client.port, "127.0.0.1");
	active.on("error", () => {});
	await once(active, "connect");
	const closed = once(active, "close");
	await clients.close();
	await closed;
	assert.equal(clients.child.exitCode, 0);
	await delay(20);
	assert.equal((await host.request("stats")).connectedPeers, 0);
});

test("oversized private commands close the owner process", {
	timeout: 10000,
}, async () => {
	const sidecar = new IrohDevProcess();
	sidecar.child.stdin.write("x".repeat(65537));
	await sidecar.exited;
	assert.equal(sidecar.child.exitCode, 0);
	await assert.rejects(sidecar.request("stats"), /closed/);
});

test("unexpected sidecar exit rejects its owner requests", {
	timeout: 10000,
}, async () => {
	const sidecar = new IrohDevProcess();
	await sidecar.request("stats");
	sidecar.child.kill("SIGKILL");
	await sidecar.exited;
	await assert.rejects(sidecar.request("stats"), /closed/);
	await sidecar.close();
});
