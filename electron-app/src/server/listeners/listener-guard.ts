import { isIP } from "node:net";
import type { RequestHandler } from "express";

/**
 * Guards on the *unauthenticated* listener WebSocket (`/api/stream-ws`).
 *
 * Listening is deliberately open — that is the product. But "open to anyone who
 * can reach the port" is not the same as "open to every web page the user
 * happens to have in a tab". WebSocket connections are exempt from the
 * same-origin policy: any site, on any origin, can open
 * `ws://localhost:3456/api/stream-ws`, subscribe, and record whatever is being
 * captured — with no prompt and no trace in the host UI. Browsers do always
 * attach an `Origin` header, so the server can refuse the ones that aren't ours.
 *
 * This is cross-site WebSocket hijacking (CSWSH) defence, nothing more. A
 * non-browser client on the LAN can omit `Origin` entirely and still connect,
 * exactly as before — that remains the accepted design, and the control token
 * is what protects everything that isn't playback.
 */

/** Control frames from listeners are small JSON; audio only ever flows outward. */
export const LISTENER_MAX_FRAGMENTS = 16;
export const LISTENER_MAX_PAYLOAD_BYTES = 64 * 1024;

/**
 * The capture helper sends binary audio frames AND app/window lists carrying a
 * base64 icon per entry, which on a busy machine runs to a few MB. Generous,
 * but bounded — the default is 100MB.
 */
export const RECORDER_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

/**
 * Host authority (`host:port`) of an origin, or null if it isn't a parseable
 * http/https origin. `null` — the literal string browsers send for sandboxed
 * or `file:` documents — is intentionally not parseable, so it gets refused.
 */
export function originAuthority(origin: string | undefined): string | null {
	if (!origin) return null;
	let url: URL;
	try {
		url = new URL(origin);
	} catch {
		return null;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return null;
	return url.host;
}

export interface ListenerOriginCheck {
	/** The request's `Origin` header, if any. */
	origin: string | undefined;
	/** The request's `Host` header. */
	host: string | undefined;
	/** Extra origins to accept, e.g. the Vite dev server in development. */
	devOrigins?: readonly string[];
}

/**
 * Accept a listener upgrade when the request either carries no `Origin` (a
 * non-browser client — the load-test script, a native player) or carries one
 * whose authority matches the `Host` it is talking to.
 *
 * Comparing authority rather than the full origin is what makes the https
 * rescue server work: a page served over TLS sends `Origin: https://host:3456`
 * while `Host` is just `host:3456`. It is also what makes the P2P tunnel work
 * unchanged — the phone's WebView loads `http://127.0.0.1:<bridgePort>/`, so
 * both headers refer to that same loopback authority no matter which machine
 * is actually serving through the tunnel.
 */
export function isAllowedListenerOrigin({
	origin,
	host,
	devOrigins = [],
}: ListenerOriginCheck): boolean {
	// No Origin at all: not a browser, so CSWSH doesn't apply.
	if (origin === undefined) return true;

	const authority = originAuthority(origin);
	if (authority === null) return false;

	if (host && authority === host) return true;

	return devOrigins.some((allowed) => originAuthority(allowed) === authority);
}

const HOST_HEADER_CHARACTERS = /^[A-Za-z0-9._\-:[\]]+$/;
const LOCAL_NETWORK_SUFFIXES = [
	".localhost",
	".local",
	".lan",
	".home",
	".internal",
	".localdomain",
	".home.arpa",
	".ts.net",
	".fritz.box",
	".attlocal.net",
];
const UNKNOWN_HOST_PAGE =
	"DiscoFish doesn't recognise this address. Open the address shown in DiscoFish or scan its QR code.";

function withoutTrailingDot(hostname: string): string {
	return hostname.endsWith(".") ? hostname.slice(0, -1) : hostname;
}

function hostHeaderName(host: string): string | null {
	if (!HOST_HEADER_CHARACTERS.test(host)) return null;
	try {
		return withoutTrailingDot(new URL(`http://${host}`).hostname);
	} catch {
		return null;
	}
}

function isIpLiteral(hostname: string): boolean {
	const unbracketed = hostname.replace(/^\[(.*)\]$/, "$1");
	return isIP(unbracketed) !== 0;
}

function isLocalNetworkName(hostname: string): boolean {
	const isSingleLabel = !hostname.includes(".");
	return (
		isSingleLabel ||
		LOCAL_NETWORK_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
	);
}

export function knownHostNames(
	machineHostname: string,
	devOrigins: readonly string[] = [],
): ReadonlySet<string> {
	const names = new Set([withoutTrailingDot(machineHostname.toLowerCase())]);
	for (const origin of devOrigins) {
		const authority = originAuthority(origin);
		const name = authority && hostHeaderName(authority);
		if (name) names.add(name);
	}
	return names;
}

export type HostHeaderVerdict = "allowed" | "malformed" | "unknown";

export function checkHostHeader(
	host: string | undefined,
	knownNames: ReadonlySet<string>,
): HostHeaderVerdict {
	if (host === undefined) return "allowed";
	const hostname = hostHeaderName(host);
	if (hostname === null) return "malformed";
	const isReachableLocally =
		isIpLiteral(hostname) ||
		isLocalNetworkName(hostname) ||
		knownNames.has(hostname);
	return isReachableLocally ? "allowed" : "unknown";
}

export function requireKnownHost(
	knownNames: ReadonlySet<string>,
): RequestHandler {
	return (req, res, next) => {
		const verdict = checkHostHeader(req.headers.host, knownNames);
		if (verdict === "allowed") {
			next();
			return;
		}
		if (verdict === "malformed") {
			res.status(400).json({ error: "Bad Request" });
			return;
		}
		const isPageLoad = req.method === "GET" && !req.path.startsWith("/api/");
		if (isPageLoad) {
			res.status(403).type("text/plain").send(UNKNOWN_HOST_PAGE);
			return;
		}
		res.status(403).json({ error: "Unknown host" });
	};
}
