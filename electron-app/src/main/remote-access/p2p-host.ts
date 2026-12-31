import { EventEmitter } from "node:events";
import path from "node:path";
import type { Diagnostics } from "@discofish/protocol";
import z32 from "z32";
import type { P2PHostStatus } from "../../shared/host-payloads";
import { keepAnnounced } from "./p2p/announcement";
import {
	createHyperDht,
	expectNatAfterMoving,
	forgetPathTo,
	hyperDhtKeyPair,
	type P2PDht,
	type P2PDhtServer,
	type P2PKeyPair,
} from "./p2p/hyperdht";
import { PairingSettings } from "./p2p/pairing-settings";
import { PeerTunnels } from "./p2p/peer-tunnels";
import { createSerialQueue } from "./serial-queue";

// P2P mode tunnels the existing HTTP+WebSocket server over the Holepunch DHT
// (https://docs.pears.com), hypertele-style, instead of re-implementing the
// audio protocol on a new transport: a DHT server listens on a persistent
// keypair, and every encrypted incoming peer socket is piped into
// 127.0.0.1:<serverPort>.
//
// The pairing code is the z32-encoded server public key — a capability:
// anyone who has it can connect, nobody else can even find the host.

const SETTINGS_FILE = "p2p.json";
// HyperDHT unannounces behind every request the DHT has queued, and a flood of
// tunnels queues thousands, draining at about 100 a second.
const UNANNOUNCE_WAIT_MS = 2000;

type Status = { host: P2PHostStatus };

type P2PHostOptions = {
	diagnostics?: Diagnostics;
	serverPort: number;
	/** Directory for the persisted keypair seed + enabled flag (userData). */
	configDir: string;
	deps?: {
		createDht: () => Promise<P2PDht>;
		keyPairFromSeed: (seed: Buffer) => P2PKeyPair | Promise<P2PKeyPair>;
	};
};

type Listing = {
	server: P2PDhtServer;
	pairingCode: string;
	stopAnnouncing: () => void;
};

const hyperDht = {
	createDht: createHyperDht,
	keyPairFromSeed: hyperDhtKeyPair,
};

function settlesWithin(work: Promise<unknown>, timeoutMs: number) {
	let timer: NodeJS.Timeout | undefined;
	const gaveUp = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, timeoutMs);
	});
	return Promise.race([work, gaveUp]).finally(() => clearTimeout(timer));
}

export class P2PHost extends EventEmitter {
	private readonly diagnostics?: Diagnostics;
	private readonly deps: NonNullable<P2PHostOptions["deps"]>;
	private readonly settings: PairingSettings;
	private readonly tunnels: PeerTunnels;
	private dht: P2PDht | null = null;
	private listing: Listing | null = null;
	// Serializes enable/disable so a fast toggle can't interleave
	// DHT setup with teardown.
	private readonly enqueue = createSerialQueue();

	constructor({
		diagnostics,
		serverPort,
		configDir,
		deps = hyperDht,
	}: P2PHostOptions) {
		super();
		this.diagnostics = diagnostics;
		this.deps = deps;
		this.tunnels = new PeerTunnels(serverPort);
		this.settings = new PairingSettings(
			path.join(configDir, SETTINGS_FILE),
			(message) => this.emit("error", message),
		);
	}

	getStatus(): Status {
		return {
			host: {
				enabled: this.listing !== null,
				pairingCode: this.listing?.pairingCode ?? null,
				connectedPeers: this.tunnels.count,
			},
		};
	}

	/** Whether a loopback socket on the server is one of this host's tunnels. */
	isTunnelPort(port: number | undefined): boolean {
		return this.tunnels.includesPort(port);
	}

	/** Re-enable host mode on startup if it was on when the app last quit. */
	restore() {
		if (!this.settings.wasHosting) return;
		this.enableHost().catch((error: unknown) => {
			const reason = error instanceof Error ? error.message : String(error);
			this.emit("error", `Could not restore P2P mode: ${reason}`);
		});
	}

	enableHost(): Promise<Status> {
		return this.enqueue(async () => {
			if (!this.listing) {
				await this.listenOn(this.settings.seed());
				this.settings.rememberHosting(true);
				this.diagnostics?.record("p2p.enabled");
			}
			return this.getStatus();
		});
	}

	disableHost(): Promise<Status> {
		return this.enqueue(async () => {
			const isHosting = this.listing !== null;
			if (isHosting) await this.stopListening();
			if (this.settings.wasHosting) this.settings.rememberHosting(false);
			if (isHosting) {
				this.diagnostics?.record("p2p.disabled");
				await this.leaveDht();
			}
			return this.getStatus();
		});
	}

	/**
	 * Rotate the host keypair. Persists a fresh seed so the old pairing code is
	 * revoked for good; if hosting is currently on, relists on the new key so a
	 * new code is available immediately. This is the only way to cut off someone
	 * who already has a leaked code.
	 */
	resetPairingCode(): Promise<Status> {
		return this.enqueue(async () => {
			const seed = this.settings.replaceSeed();
			if (this.listing) {
				await this.stopListening();
				// The new code would be announced behind whatever a flood on the old
				// one left queued, so it starts on a DHT node of its own.
				await this.leaveDht();
				await this.listenOn(seed);
			}
			return this.getStatus();
		});
	}

	destroy(): Promise<void> {
		return this.enqueue(async () => {
			// Quitting waits for this, and a relaunch announces the same code, which
			// an unannounce still queued here would withdraw once it got through.
			await this.stopListening();
			await this.leaveDht();
		});
	}

	private async listenOn(seed: Buffer) {
		const keyPair = await this.deps.keyPairFromSeed(seed);
		const dht = await this.joinDht();
		// A phone opens one tunnel per page request. Behind a carrier NAT each one
		// needs a holepunch, and HyperDHT allows one of those per 20s, so without
		// reusing the first tunnel's path the page loses requests.
		const server = dht.createServer({ reusableSocket: true }, (peer) => {
			this.tunnels.open(peer);
			peer.once("close", () => forgetPathTo(dht, peer));
		});
		try {
			await server.listen(keyPair);
		} catch (error) {
			await this.leaveDht();
			throw error;
		}
		this.listing = {
			server,
			pairingCode: z32.encode(keyPair.publicKey),
			stopAnnouncing: keepAnnounced(server, dht),
		};
	}

	// Closing a DHT server only stops new connections, so anyone holding a leaked
	// code would otherwise keep listening through the tunnel they already have.
	// Closing waits for the DHT to forget the announcement, which a busy host
	// can take minutes over, so connected peers are cut off first, and the wait
	// is cut short. The caller then drops the DHT node, announcement and all.
	private async stopListening() {
		if (!this.listing) return;
		const { server, stopAnnouncing } = this.listing;
		this.listing = null;
		stopAnnouncing();
		const closed = server.close().catch(() => {});
		this.tunnels.closeAll();
		await settlesWithin(closed, UNANNOUNCE_WAIT_MS);
	}

	private async joinDht(): Promise<P2PDht> {
		if (this.dht) return this.dht;
		const dht = await this.deps.createDht();
		expectNatAfterMoving(dht);
		// DHT nodes forget an announcement 20-40 minutes after hearing it, and a
		// host waking from a longer sleep finds its relays still answering, so it
		// would only announce again on its next cycle, up to 5 minutes later.
		dht.on("wakeup", () => this.listing?.server.refresh());
		this.dht = dht;
		return dht;
	}

	private async leaveDht() {
		const dht = this.dht;
		this.dht = null;
		await dht?.destroy({ force: true }).catch(() => {});
	}
}
