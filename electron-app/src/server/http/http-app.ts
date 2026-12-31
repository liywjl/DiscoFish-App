import type { Socket } from "node:net";
import os from "node:os";
import express from "express";
import { knownHostNames, requireKnownHost } from "../listeners/listener-guard";
import {
	CONTROL_TOKEN_HEADER,
	controlTokensMatch,
	requireControlToken,
} from "./control-auth";
import { rendererRouter } from "./renderer-files";
import { jsonErrorHandler } from "./request-errors";
import {
	createRequestAllowance,
	type IsTunnelled,
	shareAddressOf,
} from "./request-limits";
import { securityHeaders } from "./security-headers";

const JSON_BODY_LIMIT = "1mb";
const HOST_API_PREFIX = "/api/host";
// Browsers send one request at a time on a socket, so this only ever stops a
// peer that keeps pipelining without reading, whose queue would fill the heap.
const MAX_UNFINISHED_REQUESTS_PER_SOCKET = 16;
// With large headers each costs up to about 100KB of heap, and thousands of sockets
// holding them reach its limit. A browser asks for up to 6 at a time, so these allow
// over a hundred pages loading from one address and over a thousand overall.
const MAX_UNFINISHED_REQUESTS = 8192;
const MAX_UNFINISHED_REQUESTS_PER_ADDRESS = 1024;

type HttpAppOptions = {
	controlToken: string;
	devOrigins: readonly string[];
	rendererDirectory: string;
	hostRoutes: express.Router[];
	maxUnfinishedRequests?: number;
	isTunnelled?: IsTunnelled;
};

function limitUnfinishedRequests(
	controlToken: string,
	maxOverall: number,
	isTunnelled: IsTunnelled,
): express.RequestHandler {
	const allowance = createRequestAllowance({
		perAddress: Math.min(maxOverall, MAX_UNFINISHED_REQUESTS_PER_ADDRESS),
		overall: maxOverall,
	});
	const heldBySocket = new WeakMap<
		object,
		{ address: string; count: number }
	>();

	function release(socket: object, count: number) {
		const held = heldBySocket.get(socket);
		if (!held) return;
		const released = Math.min(held.count, count);
		held.count -= released;
		allowance.release(held.address, released);
	}

	function holdingFor(socket: Socket) {
		const existing = heldBySocket.get(socket);
		if (existing) return existing;
		const held = { address: shareAddressOf(socket, isTunnelled), count: 0 };
		heldBySocket.set(socket, held);
		// A queued response on a socket that goes away never closes.
		socket.once("close", () => release(socket, Number.POSITIVE_INFINITY));
		return held;
	}

	return (req, res, next) => {
		const { socket } = req;
		const held = holdingFor(socket);
		const isControl = controlTokensMatch(
			controlToken,
			req.headers[CONTROL_TOKEN_HEADER],
		);
		const isAdmitted =
			held.count < MAX_UNFINISHED_REQUESTS_PER_SOCKET &&
			allowance.admit({ address: held.address, isControl });
		if (!isAdmitted) {
			socket.destroy();
			return;
		}
		held.count++;
		res.once("close", () => release(socket, 1));
		// Starting a response before its turn opens files that are never closed if
		// the client goes away, because the response never gets the socket.
		if (res.socket) next();
		else res.once("socket", () => next());
	};
}

export function createHttpApp({
	controlToken,
	devOrigins,
	rendererDirectory,
	hostRoutes,
	maxUnfinishedRequests = MAX_UNFINISHED_REQUESTS,
	isTunnelled = () => false,
}: HttpAppOptions) {
	const app = express();
	app.use(discardBodiesWithoutToken(controlToken));
	app.disable("x-powered-by");
	app.use(
		limitUnfinishedRequests(controlToken, maxUnfinishedRequests, isTunnelled),
	);
	// First in the chain so every response carries them, including static assets
	// and the SPA fallback. Electron's session CSP only covers the host window;
	// this is what protects the phones and laptops running the listener page.
	app.use(securityHeaders());
	const allowedHostNames = knownHostNames(os.hostname(), devOrigins);
	app.use(requireKnownHost(allowedHostNames));

	// Everything under /api/host is host-only control/telemetry (app & window
	// lists, capture start/stop, channel config, P2P toggles, perf). Listeners
	// never call it — they get streams, channels, config and audio over the
	// /api/stream-ws WebSocket — so gating the whole prefix behind the launch
	// token keeps app/window titles and capture control off the LAN and away
	// from P2P peers, without affecting playback.
	app.use(HOST_API_PREFIX, requireControlToken(controlToken));
	// After the token check: buffering a body sent a byte at a time costs far more
	// memory than it costs to send, so anyone could otherwise fill the heap.
	app.use(HOST_API_PREFIX, express.json({ limit: JSON_BODY_LIMIT }));
	app.use(HOST_API_PREFIX, ...hostRoutes);

	// Serve the packaged React UI. In dev, main.ts points the window at the
	// Vite dev server on 5173, so this path isn't exercised. Registered last
	// so /api/* routes always take precedence.
	app.use(rendererRouter(rendererDirectory));
	app.use(jsonErrorHandler());

	return { app, allowedHostNames };
}

// Only a token holder's request has its body read. Node discards any other body
// when the response finishes, which a client that never reads can put off for
// good, and until then every chunk stays in memory, however small.
function discardBodiesWithoutToken(
	controlToken: string,
): express.RequestHandler {
	return (req, _res, next) => {
		const provided = req.headers[CONTROL_TOKEN_HEADER];
		if (!controlTokensMatch(controlToken, provided)) req.resume();
		next();
	};
}
