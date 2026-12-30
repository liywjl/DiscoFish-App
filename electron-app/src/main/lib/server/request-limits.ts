import type http from "node:http";
import type { Socket } from "node:net";
import { isLoopbackAddress } from "./control-auth";

// A browser sends a few dozen. Node keeps 2000 by default, and each is held on the
// heap for as long as a client leaves its request unfinished.
const MAX_HEADERS_PER_REQUEST = 64;
const HEADERS_TIMEOUT_MS = 20_000;
const MAX_PENDING_HANDSHAKES = 16_384;
const MAX_PENDING_HANDSHAKES_PER_ADDRESS = 1024;

export function configureRequestLimits(
	server: http.Server,
	handler: http.RequestListener,
	{
		maxPendingHandshakes = MAX_PENDING_HANDSHAKES,
		connectionEvent = "connection",
		isTunnelled = () => false,
	}: {
		maxPendingHandshakes?: number;
		connectionEvent?: string;
		isTunnelled?: IsTunnelled;
	} = {},
) {
	server.maxHeadersCount = MAX_HEADERS_PER_REQUEST;
	server.headersTimeout = HEADERS_TIMEOUT_MS;
	// Node otherwise answers these itself, out of reach of the request allowance.
	server.on("checkExpectation", handler);
	limitPendingHandshakes(
		server,
		maxPendingHandshakes,
		connectionEvent,
		isTunnelled,
	);
	if (connectionEvent === "secureConnection") {
		limitTlsHandshakes(server, maxPendingHandshakes);
	}
}

// A socket is only known to the limit above once its TLS handshake is done, and a
// stalled one lives for up to 120s, at about 65KB off the heap. Node doesn't link a
// finished handshake to its raw socket, but their peer address and port match.
function limitTlsHandshakes(server: http.Server, maxOverall: number) {
	const allowance = createRequestAllowance({
		perAddress: Math.min(maxOverall, MAX_PENDING_HANDSHAKES_PER_ADDRESS),
		overall: maxOverall,
	});
	const inHandshake = new Set<string>();
	const peerOf = ({ remoteAddress, remotePort }: Socket) =>
		`${remoteAddress}|${remotePort}`;

	function settle(socket: Socket, address: string, peer = peerOf(socket)) {
		if (inHandshake.delete(peer)) allowance.release(address, 1);
	}

	server.on("connection", (socket: Socket) => {
		const address = socket.remoteAddress;
		const isAdmitted =
			address !== undefined && allowance.admit({ address, isControl: false });
		if (!isAdmitted) {
			socket.destroy();
			return;
		}
		const peer = peerOf(socket);
		inHandshake.add(peer);
		socket.once("close", () => settle(socket, address, peer));
	});
	server.on("secureConnection", (socket: Socket) => {
		settle(socket, socket.remoteAddress ?? "");
	});
}

// A socket still sending a request's headers costs about 23KB of heap, and lives
// for up to 50s before Node's sweep closes it. At gigabit rates, about 190,000 of
// them reach the heap limit. One being answered stops counting, and a kept-alive
// one counts again once answered, as it may be sending its next request's headers.
// Listeners stop counting as soon as they upgrade.
function limitPendingHandshakes(
	server: http.Server,
	maxOverall: number,
	connectionEvent: string,
	isTunnelled: IsTunnelled,
) {
	const allowance = createRequestAllowance({
		perAddress: Math.min(maxOverall, MAX_PENDING_HANDSHAKES_PER_ADDRESS),
		overall: maxOverall,
	});
	const pending = new Map<Socket, string>();
	const addressOf = new WeakMap<Socket, string>();

	function hold(socket: Socket) {
		if (pending.has(socket)) return true;
		const address = addressOf.get(socket) ?? "";
		if (!allowance.admit({ address, isControl: false })) return false;
		pending.set(socket, address);
		return true;
	}

	function settle(socket: Socket) {
		const address = pending.get(socket);
		if (address === undefined) return;
		pending.delete(socket);
		allowance.release(address, 1);
	}

	server.on(connectionEvent, (socket: Socket) => {
		addressOf.set(socket, shareAddressOf(socket, isTunnelled));
		if (!hold(socket)) {
			socket.destroy();
			return;
		}
		socket.once("close", () => settle(socket));
	});
	const settleRequest = (
		request: http.IncomingMessage,
		response: http.ServerResponse,
	) => {
		const socket = request.socket as Socket;
		settle(socket);
		response.once("finish", () => {
			const isKeptAlive = !socket.destroyed && !socket.writableEnded;
			if (isKeptAlive && !hold(socket)) socket.end(() => socket.destroy());
		});
	};
	server.on("request", settleRequest);
	server.on("checkExpectation", settleRequest);
	server.on("upgrade", ({ socket }: http.IncomingMessage) =>
		settle(socket as Socket),
	);
}

const LOCAL_SHARE = "local";
const TUNNELLED_PEERS = "tunnelled";

export type IsTunnelled = (socket: Socket) => boolean;

/**
 * The address a socket is counted under. Tunnels arrive over loopback like the
 * host's window, and a pairing code holder can open thousands, so they get a
 * share of their own.
 */
export function shareAddressOf(socket: Socket, isTunnelled: IsTunnelled) {
	const address = socket.remoteAddress ?? "";
	const isTunnel = isLoopbackAddress(address) && isTunnelled(socket);
	return isTunnel ? TUNNELLED_PEERS : address;
}

/**
 * Counts HTTP requests still being answered, which hold memory for as long as a
 * client refuses to read. Listeners aren't counted: there is
 * no fixed limit on how many can join. Each network address gets a share, so
 * one client can't stop everyone loading the page, and the host's own window gets
 * its own, so it can't lock the host out either. Tunnels share one when the
 * caller can tell them apart. The control token is always admitted, because the
 * host must be able to reach its own API.
 */
export function createRequestAllowance({
	perAddress,
	overall,
}: {
	perAddress: number;
	overall: number;
}) {
	const heldByShare = new Map<string, number>();
	let heldFromNetwork = 0;

	const shareFor = (address: string) =>
		isLoopbackAddress(address) ? LOCAL_SHARE : address;
	const isNetworkShare = (share: string) =>
		share !== LOCAL_SHARE && share !== TUNNELLED_PEERS;

	return {
		admit({ address, isControl }: { address: string; isControl: boolean }) {
			const share = shareFor(address);
			const held = heldByShare.get(share) ?? 0;
			const isFromNetwork = isNetworkShare(share);
			const hasRoom = isFromNetwork
				? held < perAddress && heldFromNetwork < overall
				: held < overall;
			if (!hasRoom && !isControl) return false;
			heldByShare.set(share, held + 1);
			if (isFromNetwork) heldFromNetwork++;
			return true;
		},
		release(address: string, count: number) {
			const share = shareFor(address);
			const remaining = (heldByShare.get(share) ?? 0) - count;
			if (remaining > 0) heldByShare.set(share, remaining);
			else heldByShare.delete(share);
			if (isNetworkShare(share)) heldFromNetwork -= count;
		},
	};
}
