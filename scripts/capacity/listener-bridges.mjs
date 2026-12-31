import net from "node:net";
import DHT from "hyperdht";
import { startBridge } from "../../mobile-app/worklet/bridge.mjs";

function directListeners() {
	return { pid: null, openBridge: null, close: async () => {} };
}

async function irohListeners(ready) {
	const { IrohDevProcess } = await import("../../transport/iroh/adapter.mjs");
	const iroh = new IrohDevProcess();
	return {
		pid: iroh.child.pid,
		async openBridge() {
			const { port } = await iroh.request("client", { ticket: ready.ticket });
			return { port, close: async () => {} };
		},
		close: () => iroh.close(),
	};
}

function hyperdhtListeners(ready) {
	const createDht = () =>
		new DHT({
			bootstrap: ready.bootstrap,
			host: "127.0.0.1",
			firewalled: false,
		});
	return {
		pid: null,
		openBridge: () => startBridge(ready.pairingCode, { net, createDht }),
		close: async () => {},
	};
}

const listenerTransports = {
	local: directListeners,
	iroh: irohListeners,
	p2p: hyperdhtListeners,
};

export function startListenerTransport(transport, ready) {
	return listenerTransports[transport](ready);
}
