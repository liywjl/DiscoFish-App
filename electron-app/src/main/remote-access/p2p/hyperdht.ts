import type { Duplex } from "node:stream";

export type P2PKeyPair = { publicKey: Buffer; secretKey: Buffer };

export type P2PAddress = { host: string; port: number };

export type P2PDhtServer = {
	/** DHT nodes holding the announcement, after the host's own address if it has no NAT. */
	readonly relayAddresses: readonly P2PAddress[];
	refresh(): void;
	listen(keyPair: P2PKeyPair): Promise<void>;
	close(): Promise<void>;
};

export type P2PPeer = Duplex & { remotePublicKey?: Buffer };

export type P2PDht = {
	createServer(
		options: { reusableSocket: boolean },
		onconnection: (socket: P2PPeer) => void,
	): P2PDhtServer;
	/** The host's own address when it is reachable without a NAT, else null. */
	remoteAddress(): P2PAddress | null;
	/** False once HyperDHT finds this machine can be dialled directly. */
	firewalled: boolean;
	io: { firewalled: boolean };
	on(event: "network-change" | "wakeup", listener: () => void): unknown;
	/** Resolves with the address the pinged node sees this host at. */
	ping(address: P2PAddress): Promise<{ to: P2PAddress }>;
	destroy(options?: { force?: boolean }): Promise<void>;
	/** HyperDHT's internal record of the path each peer's tunnels reuse. */
	_socketPool?: {
		routes: { get(publicKey: Buffer): { gc(): void } | null };
	};
};

// HyperDHT keeps the path to each peer key that reuses its socket until the
// tunnel fails or the socket closes, and the host's main socket never closes,
// so a peer dialling from a new key every time would grow the host's memory
// without end. The host never dials out, so it forgets each path as its tunnel
// closes; the phone keeps its own.
export function forgetPathTo(dht: P2PDht, peer: P2PPeer) {
	if (!peer.remotePublicKey) return;
	dht._socketPool?.routes.get(peer.remotePublicKey)?.gc();
}

// A host not behind a NAT lists its own address among its relay addresses, so
// that list isn't empty even when no DHT node holds the announcement.
export function isHeldByDhtNodes(server: P2PDhtServer, dht: P2PDht) {
	const own = dht.remoteAddress();
	const isOwn = (address: P2PAddress) =>
		own !== null && address.host === own.host && address.port === own.port;
	return server.relayAddresses.some((address) => !isOwn(address));
}

// HyperDHT never reconsiders a finding that no NAT is in the way, so a
// laptop moved from a public address to behind a NAT keeps telling
// listeners to dial it directly, and they all fail. Its own wakeup
// handler has this reset commented out.
export function expectNatAfterMoving(dht: P2PDht) {
	const assumeNat = () => {
		dht.firewalled = true;
		dht.io.firewalled = true;
	};
	dht.on("network-change", assumeNat);
	dht.on("wakeup", assumeNat);
}

export async function createHyperDht(): Promise<P2PDht> {
	const { default: HyperDHT } = await import("hyperdht");
	return new HyperDHT() as unknown as P2PDht;
}

export async function hyperDhtKeyPair(seed: Buffer): Promise<P2PKeyPair> {
	const { default: HyperDHT } = await import("hyperdht");
	return HyperDHT.keyPair(seed);
}
