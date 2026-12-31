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

function dial(node: HyperDHT, publicKey: Buffer) {
	const socket = node.connect(publicKey);
	cleanups.push(() => socket.destroy());
	return new Promise<string>((resolve) => {
		socket.once("open", () => resolve("open"));
		socket.once("error", (error: NodeJS.ErrnoException) =>
			resolve(error.code ?? error.message),
		);
	});
}

// DHT nodes forget an announcement 20-40 minutes after hearing it, and a host
// that slept that long finds its relays still answering pings.
it("is reachable again soon after the host wakes from a long sleep", async () => {
	const testnet = await createTestnet(3);
	cleanups.push(() => testnet.destroy());
	const dhtNodes = [...testnet.nodes];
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
				hostNode = testnet.createNode();
				return hostNode;
			},
			keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
		},
	});
	cleanups.push(() => manager.destroy());
	const { host } = await manager.enableHost();
	const publicKey = z32.decode(host.pairingCode as string);

	for (const node of dhtNodes) node._router.forwards.clear();
	hostNode?.emit("wakeup");
	await new Promise((resolve) => setTimeout(resolve, 3000));

	const listener = testnet.createNode();
	cleanups.push(() => listener.destroy({ force: true }));
	expect(await dial(listener, publicKey)).toBe("open");
}, 20000);
