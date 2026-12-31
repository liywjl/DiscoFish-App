import net from "node:net";
import type { Duplex } from "node:stream";
import { LOOPBACK_HOST } from "../../../shared/loopback";

// How long a peer has to close a tunnel the server has finished with.
const PEER_CLOSE_WAIT_MS = 10_000;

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

/** Carries each phone's encrypted socket to the audio server on this computer. */
export class PeerTunnels {
	private readonly peers = new Set<Duplex>();
	/** The local port each tunnel dials the server from. */
	private readonly tunnelPorts = new Map<number, net.Socket>();

	constructor(private readonly serverPort: number) {}

	get count(): number {
		return this.peers.size;
	}

	/** Whether a loopback socket on the server is one of these tunnels. */
	includesPort(port: number | undefined): boolean {
		return port !== undefined && this.tunnelPorts.has(port);
	}

	open(peer: Duplex) {
		const local = net.connect({ host: LOOPBACK_HOST, port: this.serverPort });
		// Runs before the peer's first bytes are written, and the server's
		// transport only hands a socket on once its first byte arrives, so the
		// server always knows a tunnel by the time it counts it.
		local.once("connect", () => this.rememberPort(local));
		this.peers.add(peer);
		// tunnel() tears both sides down together, so one "close" is enough. It
		// fires for every terminated peer, including ones killed by teardown.
		peer.once("close", () => {
			this.peers.delete(peer);
		});
		tunnel(peer, local);
	}

	closeAll() {
		for (const peer of this.peers) peer.destroy();
	}

	private rememberPort(local: net.Socket) {
		const { localPort } = local;
		if (localPort === undefined) return;
		this.tunnelPorts.set(localPort, local);
		local.once("close", () => {
			if (this.tunnelPorts.get(localPort) === local)
				this.tunnelPorts.delete(localPort);
		});
	}
}
