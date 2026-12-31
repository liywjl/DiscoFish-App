import type http from "node:http";
import type { Duplex } from "node:stream";
import type { WebSocketServer } from "ws";
import { HOST_EVENTS_SOCKET_PATH } from "../../shared/host-events";
import {
	checkHostHeader,
	isAllowedListenerOrigin,
} from "../listeners/listener-guard";
import { controlTokensMatch, isLoopbackAddress } from "./control-auth";
import type { UpgradeHandler } from "./https-rescue";

const LISTENER_SOCKET_PATH = "/api/stream-ws";
const RECORDER_SOCKET_PATH = "/api/audio-input";

type UpgradeRouterDeps = {
	allowedHostNames: ReadonlySet<string>;
	devOrigins: readonly string[];
	controlToken: string;
	listeners: WebSocketServer;
	recorders: WebSocketServer;
	hostEvents: WebSocketServer;
};

type UpgradeRoute = {
	admits(req: http.IncomingMessage, url: URL): boolean;
	server: WebSocketServer;
};

function parseRequestUrl(requestUrl: string | undefined): URL | null {
	try {
		return new URL(requestUrl || "/", "http://discofish.invalid");
	} catch {
		return null;
	}
}

/** Refuse an upgrade with a real HTTP status, so browsers log something useful. */
function refuseUpgrade(socket: Duplex, status: string) {
	try {
		socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
	} catch {
		// socket already gone
	}
	socket.destroy();
}

function hostRefusal(
	req: http.IncomingMessage,
	allowedHostNames: ReadonlySet<string>,
): string | null {
	const hostVerdict = checkHostHeader(req.headers.host, allowedHostNames);
	if (hostVerdict === "malformed") return "400 Bad Request";
	if (hostVerdict === "unknown") return "403 Forbidden";
	return null;
}

// Shared by the plain HTTP server and the TLS rescue server so WebSocket
// upgrades work identically over ws:// and wss://.
export function createUpgradeRouter({
	allowedHostNames,
	devOrigins,
	controlToken,
	listeners,
	recorders,
	hostEvents,
}: UpgradeRouterDeps): UpgradeHandler {
	const routes = new Map<string, UpgradeRoute>([
		[
			LISTENER_SOCKET_PATH,
			{
				// WebSockets ignore the same-origin policy, so without this any web
				// page in any tab could open this socket and silently record whatever
				// is being captured. Browsers always send Origin; non-browser clients
				// omit it and are unaffected.
				admits: (req) =>
					isAllowedListenerOrigin({
						origin: req.headers.origin,
						host: req.headers.host,
						devOrigins,
					}),
				server: listeners,
			},
		],
		[
			RECORDER_SOCKET_PATH,
			{
				// The recorder is always local and dials in with the launch
				// token on its URL. Require both: loopback keeps LAN devices out; the
				// token keeps out P2P peers, who also appear as 127.0.0.1 because the
				// host pipes them there. Without this, anything on the network could
				// impersonate the audio source — inject audio, forge the app list, or
				// kill a real capture.
				admits: (req, url) =>
					isLoopbackAddress(req.socket.remoteAddress) &&
					controlTokensMatch(controlToken, url.searchParams.get("token")),
				server: recorders,
			},
		],
		[
			HOST_EVENTS_SOCKET_PATH,
			{
				admits: (_req, url) =>
					controlTokensMatch(controlToken, url.searchParams.get("token")),
				server: hostEvents,
			},
		],
	]);

	return (req, socket, head) => {
		const url = parseRequestUrl(req.url);
		if (url === null) {
			refuseUpgrade(socket, "400 Bad Request");
			return;
		}
		const refusal = hostRefusal(req, allowedHostNames);
		if (refusal) {
			refuseUpgrade(socket, refusal);
			return;
		}
		const route = routes.get(url.pathname);
		if (!route) {
			refuseUpgrade(socket, "404 Not Found");
			return;
		}
		if (!route.admits(req, url)) {
			refuseUpgrade(socket, "403 Forbidden");
			return;
		}
		route.server.handleUpgrade(req, socket, head, (ws) => {
			route.server.emit("connection", ws, req);
		});
	};
}
