// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import HyperDHT from "hyperdht";
import { afterEach, expect, it } from "vitest";
import z32 from "z32";
import { P2PManager } from "./p2p";

const require = createRequire(import.meta.url);
const createTestnet = require("hyperdht/testnet");

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Whether a fresh node can find the host's announcement. Dialling a host forced
// out of firewalled mode fails on the loopback testnet, so this checks the
// announcement a dial would need.
async function findsAnnouncement(node: HyperDHT, publicKey: Buffer) {
	const query = (
		node as unknown as {
			findPeer(key: Buffer): AsyncIterable<{ peer?: unknown }>;
		}
	).findPeer(publicKey);
	for await (const reply of query) if (reply.peer) return true;
	return false;
}

type UdxSocket = { trySend(...args: unknown[]): void };

// Drops every packet the node sends, as a machine whose network isn't back yet.
function cutOff(node: HyperDHT) {
	const io = (node as unknown as { io: Record<string, UdxSocket> }).io;
	const sockets = [io.clientSocket, io.serverSocket];
	const sends = sockets.map((socket) => socket.trySend);
	for (const socket of sockets) socket.trySend = () => undefined;
	return () =>
		sockets.forEach((socket, index) => {
			socket.trySend = sends[index];
		});
}

// A host with a public address (no NAT in front of it) lists its own address
// among its relay addresses, so that list is never empty, even when no DHT node
// holds the announcement.
it("announces again once the network returns to a host not behind a NAT", async () => {
	const testnet = await createTestnet(3);
	cleanups.push(() => testnet.destroy());
	const audioServer = net.createServer((socket) => {
		socket.on("error", () => undefined);
		socket.end("audio");
	});
	await new Promise<void>((resolve) =>
		audioServer.listen(0, "127.0.0.1", resolve),
	);
	cleanups.push(() => {
		audioServer.close();
	});
	let hostNode: HyperDHT | undefined;
	const manager = new P2PManager({
		serverPort: (audioServer.address() as net.AddressInfo).port,
		configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
		deps: {
			createDht: async () => {
				hostNode = testnet.createNode({ firewalled: false });
				return hostNode;
			},
			keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
		},
	});
	cleanups.push(() => manager.destroy());
	const { host } = await manager.enableHost();
	const publicKey = z32.decode(host.pairingCode as string);
	const node = hostNode as HyperDHT;
	expect(node.remoteAddress()).not.toBeNull();
	const listener = testnet.createNode();
	cleanups.push(() => listener.destroy({ force: true }));
	expect(await findsAnnouncement(listener, publicKey)).toBe(true);

	// Asleep past the DHT's memory of the announcement, then woken while the
	// network is still down: HyperDHT's announce attempt reaches nobody.
	for (const dhtNode of testnet.nodes) dhtNode._router.forwards.clear();
	const reconnect = cutOff(node);
	node.emit("network-change", []);
	await wait(8000);
	reconnect();
	await wait(12000);

	expect(await findsAnnouncement(listener, publicKey)).toBe(true);
}, 40000);
