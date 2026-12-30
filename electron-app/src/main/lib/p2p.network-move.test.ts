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

type DhtNode = HyperDHT & {
	remoteAddress(): { host: string; port: number } | null;
};

// A host whose DHT node found it can be dialled directly, as on a public
// address with no NAT in front of it.
async function startPublicHost() {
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
	let hostNode: DhtNode | undefined;
	const manager = new P2PManager({
		serverPort: (audioServer.address() as net.AddressInfo).port,
		configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
		deps: {
			createDht: async () => {
				hostNode = testnet.createNode({ firewalled: false });
				return hostNode as DhtNode;
			},
			keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
		},
	});
	cleanups.push(() => manager.destroy());
	const { host } = await manager.enableHost();
	const node = hostNode as DhtNode;
	expect(node.remoteAddress()).not.toBeNull();
	return { testnet, node, code: host.pairingCode as string };
}

async function dialsAudio(testnet: { createNode(): HyperDHT }, code: string) {
	const listener = testnet.createNode();
	cleanups.push(() => listener.destroy({ force: true }));
	const socket = listener.connect(z32.decode(code));
	socket.on("error", () => undefined);
	const received = await new Promise<string>((resolve) => {
		let text = "";
		socket.on("data", (chunk: Buffer) => {
			text += chunk.toString();
		});
		socket.once("end", () => resolve(text));
		socket.once("close", () => resolve(text));
	});
	socket.destroy();
	return received;
}

// The host tells each listener in its handshake whether to dial it directly,
// at the address remoteAddress() gives. HyperDHT settles that once, so a laptop
// that moves from a public address to behind a NAT would keep sending phones
// to an address that can't be dialled, and every connection would fail.
it("stops offering a direct address once its network changes", async () => {
	const { node } = await startPublicHost();

	node.emit("network-change", []);

	expect(node.remoteAddress()).toBeNull();
}, 20000);

it("stops offering a direct address after waking from sleep", async () => {
	const { node } = await startPublicHost();

	node.emit("wakeup");

	expect(node.remoteAddress()).toBeNull();
}, 20000);

it("is still reached after a network change", async () => {
	const { testnet, node, code } = await startPublicHost();

	node.emit("network-change", []);

	expect(await dialsAudio(testnet, code)).toBe("audio");
}, 30000);
