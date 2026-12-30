import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { Duplex } from "node:stream";
import type { Diagnostics } from "@discofish/protocol";
import z32 from "z32";
import { createSerialQueue } from "./serial-queue";

// P2P mode tunnels the existing HTTP+WebSocket server over the Holepunch DHT
// (https://docs.pears.com), hypertele-style, instead of re-implementing the
// audio protocol on a new transport: a DHT server listens on a persistent
// keypair, and every encrypted incoming peer socket is piped into
// 127.0.0.1:<serverPort>.
//
// The pairing code is the z32-encoded server public key — a capability:
// anyone who has it can connect, nobody else can even find the host.

const PAIRING_CODE_BYTES = 32;
const CONFIG_FILE = "p2p.json";
// HyperDHT's own announce loop retries every 5 minutes, and nothing wakes it when
// the route to the DHT comes back without an interface change.
const ANNOUNCE_RETRY_MS = 10_000;
// HyperDHT unannounces behind every request the DHT has queued, and a flood of
// tunnels queues thousands, draining at about 100 a second.
const UNANNOUNCE_WAIT_MS = 2000;
// DHT nodes forward dials to the address they saw the host announce from, and
// HyperDHT only announces again every 5 minutes, or when this machine's own
// network changes. A NAT given a new public address by the ISP, or a carrier NAT
// re-mapping the host, changes nothing on the machine.
const PUBLIC_ADDRESS_CHECK_MS = 10_000;
// How long a peer has to close a tunnel the server has finished with.
const PEER_CLOSE_WAIT_MS = 10_000;

export type P2PKeyPair = { publicKey: Buffer; secretKey: Buffer };

export type P2PAddress = { host: string; port: number };

export type P2PDhtServer = {
	/** DHT nodes holding the announcement, after the host's own address if it has no NAT. */
	readonly relayAddresses: readonly P2PAddress[];
	refresh(): void;
	listen(keyPair: P2PKeyPair): Promise<void>;
	close(): Promise<void>;
};

type P2PPeer = Duplex & { remotePublicKey?: Buffer };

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

type P2PDeps = {
	createDht: () => Promise<P2PDht>;
	keyPairFromSeed: (seed: Buffer) => P2PKeyPair;
};

export type P2PStatus = {
	host: {
		enabled: boolean;
		pairingCode: string | null;
		/**
		 * Peers currently tunnelled in on the pairing code. The pairing code is a
		 * durable capability and host mode is restored automatically at launch, so
		 * without this the host has no way to know anyone is listening — every
		 * peer reaches the audio server as 127.0.0.1, indistinguishable from the
		 * desktop UI itself. Counted here, where the sockets actually are.
		 */
		connectedPeers: number;
	};
};

export type P2PManagerOptions = {
	diagnostics?: Diagnostics;
	serverPort: number;
	/** Directory for the persisted keypair seed + enabled flag (userData). */
	configDir: string;
	deps?: P2PDeps;
};

type P2PConfig = {
	seedHex: string;
	hostEnabled: boolean;
};

// HyperDHT keeps the path to each peer key that reuses its socket until the
// tunnel fails or the socket closes, and the host's main socket never closes,
// so a peer dialling from a new key every time would grow the host's memory
// without end. The host never dials out, so it forgets each path as its tunnel
// closes; the phone keeps its own.
function forgetPathTo(dht: P2PDht, peer: P2PPeer) {
	if (!peer.remotePublicKey) return;
	dht._socketPool?.routes.get(peer.remotePublicKey)?.gc();
}

async function defaultCreateDht(): Promise<P2PDht> {
	const { default: HyperDHT } = await import("hyperdht");
	return new HyperDHT() as unknown as P2PDht;
}

async function defaultKeyPairFromSeed(seed: Buffer): Promise<P2PKeyPair> {
	const { default: HyperDHT } = await import("hyperdht");
	return HyperDHT.keyPair(seed);
}

// A host not behind a NAT lists its own address among its relay addresses, so
// that list isn't empty even when no DHT node holds the announcement.
function isHeldByDhtNodes(server: P2PDhtServer, dht: P2PDht) {
	const own = dht.remoteAddress();
	const isOwn = (address: P2PAddress) =>
		own !== null && address.host === own.host && address.port === own.port;
	return server.relayAddresses.some((address) => !isOwn(address));
}

/**
 * Pipe a peer and its server socket into each other; when either side dies, kill
 * both. A phone forgets the path it punched when a tunnel is reset, so when the
 * server finishes with a socket it has answered on, the tunnel is ended instead,
 * and the phone gets a moment to close its side. A socket the server refused is
 * cut at once.
 */
function tunnel(peer: Duplex, local: Duplex) {
	const teardown = () => {
		peer.destroy();
		local.destroy();
	};
	peer.on("error", teardown);
	local.on("error", teardown);
	peer.on("close", teardown);
	let hasAnswered = false;
	local.once("data", () => {
		hasAnswered = true;
	});
	local.on("close", () => {
		if (hasAnswered) setTimeout(teardown, PEER_CLOSE_WAIT_MS).unref();
		else teardown();
	});
	local.pipe(peer);
	// Not peer.pipe(local): the peer's stream library resets the peer as soon as
	// the server socket closes.
	peer.on("data", (chunk) => {
		if (!local.destroyed && !local.write(chunk)) peer.pause();
	});
	local.on("drain", () => peer.resume());
	peer.on("end", () => local.end());
}

// The file holds the seed behind the pairing code. Rewriting it in place would
// lose the code to a full disk or a crash at the wrong moment.
function writeFileAtomically(file: string, contents: string) {
	const temporary = `${file}.tmp`;
	const descriptor = fs.openSync(temporary, "w", 0o600);
	try {
		fs.writeFileSync(descriptor, contents);
		fs.fsyncSync(descriptor);
	} finally {
		fs.closeSync(descriptor);
	}
	fs.renameSync(temporary, file);
}

export class P2PManager extends EventEmitter {
	private readonly diagnostics?: Diagnostics;
	private readonly serverPort: number;
	private readonly configDir: string;
	private readonly createDht: () => Promise<P2PDht>;
	private readonly keyPairFromSeed: (
		seed: Buffer,
	) => P2PKeyPair | Promise<P2PKeyPair>;

	private config: P2PConfig | null | undefined;
	private dht: P2PDht | null = null;
	private dhtServer: P2PDhtServer | null = null;
	private pairingCode: string | null = null;
	/** Live tunnelled peers, so the host UI can show that someone is listening. */
	private readonly activePeers = new Set<Duplex>();
	/** The local port each tunnel dials the server from. */
	private readonly tunnelPorts = new Map<number, net.Socket>();
	// Serializes enable/disable so a fast toggle can't interleave
	// DHT setup with teardown.
	private readonly enqueue = createSerialQueue();

	constructor(options: P2PManagerOptions) {
		super();
		this.diagnostics = options.diagnostics;
		this.serverPort = options.serverPort;
		this.configDir = options.configDir;
		this.createDht = options.deps?.createDht ?? defaultCreateDht;
		this.keyPairFromSeed =
			options.deps?.keyPairFromSeed ?? defaultKeyPairFromSeed;
	}

	getStatus(): P2PStatus {
		return {
			host: {
				enabled: this.dhtServer !== null,
				pairingCode: this.dhtServer ? this.pairingCode : null,
				connectedPeers: this.activePeers.size,
			},
		};
	}

	/** Re-enable host mode on startup if it was on when the app last quit. */
	restore() {
		if (!this.readConfig()?.hostEnabled) return;
		this.enableHost().catch((err: unknown) => {
			this.emit(
				"error",
				`Could not restore P2P mode: ${err instanceof Error ? err.message : String(err)}`,
			);
		});
	}

	enableHost(): Promise<P2PStatus> {
		return this.enqueue(async () => {
			if (!this.dhtServer) {
				await this.listenOn(this.loadOrCreateSeed());
				this.writeConfig({ hostEnabled: true });
				this.diagnostics?.record("p2p.enabled");
			}
			return this.getStatus();
		});
	}

	disableHost(): Promise<P2PStatus> {
		return this.enqueue(async () => {
			const wasHosting = this.dhtServer !== null;
			if (wasHosting) await this.stopHosting();
			if (this.readConfig()?.hostEnabled)
				this.writeConfig({ hostEnabled: false });
			if (wasHosting) {
				this.diagnostics?.record("p2p.disabled");
				await this.maybeTeardownDht();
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
	resetPairingCode(): Promise<P2PStatus> {
		return this.enqueue(async () => {
			const seed = crypto.randomBytes(PAIRING_CODE_BYTES);
			// Revoked for this session even if the save fails, but the saved seed
			// still gives the old code at the next start, so say so.
			this.writeConfig(
				{ seedHex: seed.toString("hex") },
				"The new pairing code couldn't be saved, so the old code will work again after DiscoFish restarts. Reset again once the settings folder can be written",
			);

			if (this.dhtServer) {
				await this.stopHosting();
				// The new code would be announced behind whatever a flood on the old
				// one left queued, so it starts on a DHT node of its own.
				await this.maybeTeardownDht();
				await this.listenOn(seed);
			} else {
				this.pairingCode = null;
			}
			return this.getStatus();
		});
	}

	destroy(): Promise<void> {
		return this.enqueue(async () => {
			// Quitting waits for this, and a relaunch announces the same code, which
			// an unannounce still queued here would withdraw once it got through.
			await this.stopHosting();
			await this.maybeTeardownDht();
		});
	}

	private async listenOn(seed: Buffer) {
		const keyPair = await this.keyPairFromSeed(seed);
		const dht = await this.ensureDht();
		// A phone opens one tunnel per page request. Behind a carrier NAT each one
		// needs a holepunch, and HyperDHT allows one of those per 20s, so without
		// reusing the first tunnel's path the page loses requests.
		const server = dht.createServer({ reusableSocket: true }, (peer) => {
			this.handleIncomingPeer(peer);
			peer.once("close", () => forgetPathTo(dht, peer));
		});
		try {
			await server.listen(keyPair);
		} catch (err) {
			await this.maybeTeardownDht();
			throw err;
		}
		this.dhtServer = server;
		this.pairingCode = z32.encode(keyPair.publicKey);
		this.retryAnnounceWhileUnreachable(server, dht);
		this.announceAgainWhenPublicAddressMoves(server, dht);
	}

	private announceAgainWhenPublicAddressMoves(
		server: P2PDhtServer,
		dht: P2PDht,
	) {
		let last: { relay: string; seenAt: string } | null = null;
		const check = async () => {
			const relay = server.relayAddresses.at(-1);
			if (!relay) return;
			const reply = await dht.ping(relay).catch(() => null);
			if (!reply || this.dhtServer !== server) return;
			const current = {
				relay: `${relay.host}:${relay.port}`,
				seenAt: `${reply.to.host}:${reply.to.port}`,
			};
			const moved =
				last?.relay === current.relay && last.seenAt !== current.seenAt;
			if (moved) server.refresh();
			last = current;
		};
		const timer = setInterval(() => {
			if (this.dhtServer === server) void check();
			else clearInterval(timer);
		}, PUBLIC_ADDRESS_CHECK_MS);
		timer.unref();
	}

	private retryAnnounceWhileUnreachable(server: P2PDhtServer, dht: P2PDht) {
		const retry = setInterval(() => {
			if (this.dhtServer !== server) clearInterval(retry);
			else if (!isHeldByDhtNodes(server, dht)) server.refresh();
		}, ANNOUNCE_RETRY_MS);
		retry.unref();
	}

	/** Whether a loopback socket on the server is one of this host's tunnels. */
	isTunnelPort(port: number | undefined): boolean {
		return port !== undefined && this.tunnelPorts.has(port);
	}

	private handleIncomingPeer(peer: Duplex) {
		const local = net.connect({ host: "127.0.0.1", port: this.serverPort });
		// Runs before the peer's first bytes are written, and the server's
		// transport only hands a socket on once its first byte arrives, so the
		// server always knows a tunnel by the time it counts it.
		local.once("connect", () => {
			const { localPort } = local;
			if (localPort === undefined) return;
			this.tunnelPorts.set(localPort, local);
			local.once("close", () => {
				if (this.tunnelPorts.get(localPort) === local)
					this.tunnelPorts.delete(localPort);
			});
		});
		this.activePeers.add(peer);
		// tunnel() tears both sides down together, so one "close" is enough. It
		// fires for every terminated peer, including ones killed by teardown.
		peer.once("close", () => {
			this.activePeers.delete(peer);
			this.emit("peers-changed", this.activePeers.size);
		});
		this.emit("peers-changed", this.activePeers.size);
		tunnel(peer, local);
	}

	// Closing a DHT server only stops new connections, so anyone holding a leaked
	// code would otherwise keep listening through the tunnel they already have.
	// Closing waits for the DHT to forget the announcement, which a busy host
	// can take minutes over, so connected peers are cut off first, and the wait
	// is cut short. The caller then drops the DHT node, announcement and all.
	private async stopHosting() {
		const server = this.dhtServer;
		this.dhtServer = null;
		const closed = server?.close().catch(() => {});
		this.disconnectPeers();
		let timer: NodeJS.Timeout | undefined;
		const gaveUp = new Promise<void>((resolve) => {
			timer = setTimeout(resolve, UNANNOUNCE_WAIT_MS);
		});
		await Promise.race([closed, gaveUp]);
		clearTimeout(timer);
	}

	private disconnectPeers() {
		for (const peer of this.activePeers) peer.destroy();
	}

	private async ensureDht(): Promise<P2PDht> {
		if (!this.dht) {
			const dht = await this.createDht();
			// HyperDHT never reconsiders a finding that no NAT is in the way, so a
			// laptop moved from a public address to behind a NAT keeps telling
			// listeners to dial it directly, and they all fail. Its own wakeup
			// handler has this reset commented out.
			const assumeNat = () => {
				dht.firewalled = true;
				dht.io.firewalled = true;
			};
			dht.on("network-change", assumeNat);
			dht.on("wakeup", assumeNat);
			// DHT nodes forget an announcement 20-40 minutes after hearing it, and a
			// host waking from a longer sleep finds its relays still answering, so it
			// would only announce again on its next cycle, up to 5 minutes later.
			dht.on("wakeup", () => this.dhtServer?.refresh());
			this.dht = dht;
		}
		return this.dht;
	}

	private async maybeTeardownDht() {
		if (this.dht && !this.dhtServer) {
			const dht = this.dht;
			this.dht = null;
			await dht.destroy({ force: true }).catch(() => {});
		}
	}

	private configPath() {
		return path.join(this.configDir, CONFIG_FILE);
	}

	private readConfig(): P2PConfig | null {
		if (this.config === undefined) this.config = this.loadConfigFile();
		return this.config;
	}

	// Failing this mustn't look like having no settings, which would change the
	// pairing code on every start for a file on a read-only mount.
	private tightenConfigPermissions() {
		if (process.platform === "win32") return;
		try {
			fs.chmodSync(this.configPath(), 0o600);
		} catch {}
	}

	private loadConfigFile(): P2PConfig | null {
		this.tightenConfigPermissions();
		try {
			const raw = fs.readFileSync(this.configPath(), "utf8");
			const parsed = JSON.parse(raw) as Partial<P2PConfig>;
			if (typeof parsed.seedHex !== "string") return null;
			return {
				seedHex: parsed.seedHex,
				hostEnabled: parsed.hostEnabled === true,
			};
		} catch {
			return null;
		}
	}

	private writeConfig(
		update: Partial<P2PConfig>,
		failure = "Could not save P2P settings",
	) {
		const current = this.readConfig() ?? {
			seedHex: crypto.randomBytes(PAIRING_CODE_BYTES).toString("hex"),
			hostEnabled: false,
		};
		const merged = { ...current, ...update };
		// Kept even if saving fails: the next save must not invent a different seed
		// from the one behind the code on screen.
		this.config = merged;
		try {
			fs.mkdirSync(this.configDir, { recursive: true });
			writeFileAtomically(
				this.configPath(),
				`${JSON.stringify(merged, null, "\t")}\n`,
			);
		} catch (err) {
			this.emit(
				"error",
				`${failure}: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}

	/**
	 * The seed (not the derived secret key) is what's persisted; the same seed
	 * always derives the same keypair, so the pairing code survives restarts
	 * and friends don't need a new code every session.
	 */
	private loadOrCreateSeed(): Buffer {
		const existing = this.readConfig();
		if (existing && /^[0-9a-f]{64}$/.test(existing.seedHex)) {
			return Buffer.from(existing.seedHex, "hex");
		}
		const seed = crypto.randomBytes(PAIRING_CODE_BYTES);
		this.writeConfig({ seedHex: seed.toString("hex") });
		return seed;
	}
}
