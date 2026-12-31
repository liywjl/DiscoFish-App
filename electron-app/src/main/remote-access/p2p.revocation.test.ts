// @vitest-environment node
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import HyperDHT from "hyperdht";
import { afterEach, describe, expect, it, vi } from "vitest";
import z32 from "z32";
import { P2PManager } from "./p2p";

const require = createRequire(import.meta.url);
const createTestnet = require("hyperdht/testnet");

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function hostOnPrivateDht() {
	const testnet = await createTestnet(3);
	cleanups.push(() => testnet.destroy());
	const audioServer = net.createServer((socket) => {
		socket.on("error", () => undefined);
		socket.write("audio");
	});
	await new Promise<void>((resolve) =>
		audioServer.listen(0, "127.0.0.1", resolve),
	);
	cleanups.push(() => {
		audioServer.close();
	});
	const manager = new P2PManager({
		serverPort: (audioServer.address() as net.AddressInfo).port,
		configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
		deps: {
			createDht: async () => testnet.createNode(),
			keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
		},
	});
	cleanups.push(() => manager.destroy());
	const listenerNode = testnet.createNode();
	cleanups.push(() => listenerNode.destroy({ force: true }));
	return { manager, listenerNode };
}

describe("resetPairingCode on a real DHT", () => {
	it("disconnects a listener already connected with the old code", async () => {
		const { manager, listenerNode } = await hostOnPrivateDht();
		const { host } = await manager.enableHost();
		const peer = listenerNode.connect(z32.decode(host.pairingCode as string));
		peer.on("error", () => undefined);
		cleanups.push(() => peer.destroy());
		const peerClosed = vi.fn();
		peer.on("close", peerClosed);
		await once(peer, "data");

		await manager.resetPairingCode();

		await vi.waitFor(() => expect(peerClosed).toHaveBeenCalled(), {
			timeout: 5000,
		});
		expect(manager.getStatus().host.connectedPeers).toBe(0);
	}, 20000);
});
