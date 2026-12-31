import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import DHT from "hyperdht";
import createTestnet from "hyperdht/testnet.js";
import { requireHostBuild } from "./host-build.mjs";

const privateDhtNodes = 3;

function localPeers() {
	return {
		ready: {},
		connectedPeers: async () => 0,
		close: async () => {},
	};
}

async function irohPeers(port) {
	const { IrohDevProcess } = await import("../../transport/iroh/adapter.mjs");
	const iroh = new IrohDevProcess();
	const ready = await iroh.request("host", { port });
	return {
		ready,
		connectedPeers: async () => (await iroh.request("stats")).connectedPeers,
		close: () => iroh.close(),
	};
}

async function hyperdhtPeers(port) {
	const { P2PManager } = requireHostBuild("main/remote-access/p2p");
	const testnet = await createTestnet(privateDhtNodes);
	const configDir = mkdtempSync(
		path.join(os.tmpdir(), "discofish-capacity-p2p-"),
	);
	const p2p = new P2PManager({
		serverPort: port,
		configDir,
		deps: {
			createDht: async () => testnet.createNode({ firewalled: false }),
			keyPairFromSeed: (seed) => DHT.keyPair(seed),
		},
	});
	const status = await p2p.enableHost();
	return {
		ready: {
			bootstrap: testnet.bootstrap,
			pairingCode: status.host.pairingCode,
		},
		connectedPeers: async () => p2p.getStatus().host.connectedPeers ?? 0,
		async close() {
			await p2p.destroy();
			await testnet.destroy();
			rmSync(configDir, { recursive: true, force: true });
		},
	};
}

const peerTransports = {
	local: localPeers,
	iroh: irohPeers,
	p2p: hyperdhtPeers,
};

export function startPeerTransport(transport, port) {
	return peerTransports[transport](port);
}
