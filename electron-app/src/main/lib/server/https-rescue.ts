import fs from "node:fs";
import type http from "node:http";
import https from "node:https";
import type { Socket } from "node:net";
import path from "node:path";
import tls from "node:tls";
import { configureRequestLimits } from "./request-limits";

/**
 * HTTPS mirror for phones and desktops that auto-upgrade http:// to https://.
 *
 * iOS and modern Chrome often rewrite an http:// URL to https:// when it is
 * opened from a QR scan or the address bar — and Chrome additionally CACHES
 * a successful upgrade per host, after which it re-upgrades every plain
 * http:// navigation. Redirecting https→http therefore loops: the browser
 * upgrades, we redirect down, the browser upgrades again.
 *
 * So we don't redirect. The main listen socket sniffs the first byte of
 * every connection (TLS handshakes always start with 0x16) and hands TLS
 * connections to this server, which holds a throwaway self-signed
 * certificate and serves the FULL app — same Express handler, same
 * WebSocket upgrade path. The user taps through one certificate warning and
 * everything works over https; the page derives wss:// from its own scheme,
 * which lands back on the same port and is routed here too.
 *
 * The self-signed key is not a secret and protects nothing — it exists only
 * so that browsers insisting on TLS have something to talk to on a LAN host
 * that can never hold a CA-signed certificate. It is kept across launches where
 * a file is given: a browser accepts the warning for one certificate, so a new
 * one would stop an open listener page reconnecting after a host restart.
 */

/**
 * Build an http:// URL from an incoming request's Host header. Kept as a
 * utility (and for tests); returns null when the header is missing or
 * contains characters that have no business in a host, which defends any
 * header echo against injection.
 */
export function buildHttpRedirectUrl(
	hostHeader: string | undefined,
	requestUrl: string | undefined,
): string | null {
	if (!hostHeader) return null;
	if (!/^[A-Za-z0-9.\-:[\]]+$/.test(hostHeader)) return null;
	const pathPart =
		requestUrl?.startsWith("/") && !requestUrl.includes("\\")
			? requestUrl
			: "/";
	return `http://${hostHeader}${pathPart}`;
}

type CertificatePems = { private: string; cert: string };

function readCertificate(file: string | undefined): CertificatePems | null {
	if (!file) return null;
	try {
		const { private: key, cert } = JSON.parse(fs.readFileSync(file, "utf8"));
		if (typeof key !== "string" || typeof cert !== "string") return null;
		// Throws on anything unusable, so a damaged file means a new certificate.
		tls.createSecureContext({ key, cert });
		return { private: key, cert };
	} catch {
		return null;
	}
}

function saveCertificate(
	file: string | undefined,
	{ private: key, cert }: CertificatePems,
	log: Pick<Console, "warn">,
) {
	if (!file) return;
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify({ private: key, cert }), {
			mode: 0o600,
		});
		fs.chmodSync(file, 0o600);
	} catch (err) {
		log.warn("[https-rescue] could not save the certificate:", err);
	}
}

export interface TlsRescue {
	/** Hand a sniffed TLS connection to the rescue server (or fail it fast). */
	handleConnection: (socket: Socket) => void;
	close: () => void;
}

export type UpgradeHandler = (
	req: http.IncomingMessage,
	socket: import("node:stream").Duplex,
	head: Buffer,
) => void;

/**
 * Create the rescue handler serving `requestListener` (the same Express app
 * as the plain HTTP server) over TLS, with `onUpgrade` mirrored so WebSocket
 * connections work over wss://. Certificate generation runs in the
 * background; until it is ready (or if it fails, e.g. the `selfsigned`
 * dependency is missing), TLS connections are destroyed immediately — a
 * fast clean close, which lets browsers that support automatic https→http
 * fallback recover on their own.
 */
export function createTlsRescue(
	requestListener: http.RequestListener,
	onUpgrade?: UpgradeHandler,
	log: Pick<Console, "log" | "warn"> = console,
	certificateFile?: string,
): TlsRescue {
	let server: https.Server | null = null;
	let closed = false;
	let hasStartedTimeouts = false;

	function serve(pems: CertificatePems) {
		server = https.createServer(
			{ key: pems.private, cert: pems.cert },
			requestListener,
		);
		configureRequestLimits(server, requestListener, {
			connectionEvent: "secureConnection",
		});
		if (onUpgrade) server.on("upgrade", onUpgrade);
		// Browsers probing then abandoning the handshake are routine;
		// never let them surface as uncaught errors.
		server.on("tlsClientError", (_err, tlsSocket) => {
			tlsSocket.destroy();
		});
		log.log("[https-rescue] ready: https listeners get the full app over TLS");
	}

	void (async () => {
		try {
			const saved = readCertificate(certificateFile);
			if (saved) {
				if (!closed) serve(saved);
				return;
			}
			const selfsigned = await import("selfsigned");
			selfsigned.generate(
				[{ name: "commonName", value: "discofish.local" }],
				{ days: 3650, keySize: 2048, algorithm: "sha256" },
				(err, pems) => {
					if (err || closed) {
						if (err) log.warn("[https-rescue] cert generation failed:", err);
						return;
					}
					saveCertificate(certificateFile, pems, log);
					serve(pems);
				},
			);
		} catch (err) {
			log.warn(
				"[https-rescue] unavailable (selfsigned not installed?):",
				err instanceof Error ? err.message : err,
			);
		}
	})();

	return {
		handleConnection(socket) {
			if (server && !closed) {
				// As for the plain server: this starts Node's request timeouts.
				if (!hasStartedTimeouts) server.emit("listening");
				hasStartedTimeouts = true;
				server.emit("connection", socket);
			} else {
				socket.destroy();
			}
		},
		close() {
			closed = true;
			server?.close();
			server = null;
		},
	};
}
