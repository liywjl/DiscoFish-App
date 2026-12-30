import crypto from "node:crypto";
import type { RequestHandler } from "express";

// Shared secret that proves a request comes from the genuine desktop host UI
// (or the local capture helper), not from a LAN device or a P2P peer tunnelled
// into 127.0.0.1. Generated fresh per app launch; never persisted, never sent
// to listeners. The desktop renderer receives it through the preload bridge and
// the capture helper through its connect URL.
const CONTROL_TOKEN_BYTES = 32;
export const CONTROL_TOKEN_HEADER = "x-control-token";

export function generateControlToken(): string {
	return crypto.randomBytes(CONTROL_TOKEN_BYTES).toString("hex");
}

/** Constant-time compare that tolerates a missing/short/wrong-length input. */
export function controlTokensMatch(
	expected: string,
	provided: unknown,
): boolean {
	if (typeof provided !== "string" || provided.length === 0) return false;
	const a = Buffer.from(expected);
	const b = Buffer.from(provided);
	// timingSafeEqual throws on length mismatch, so guard first. The length of a
	// token is not itself a secret, so this early return leaks nothing useful.
	if (a.length !== b.length) return false;
	return crypto.timingSafeEqual(a, b);
}

/**
 * Loopback covers the desktop UI (served from localhost) AND P2P peers, since
 * the host pipes each incoming peer into 127.0.0.1. So this check alone can't
 * distinguish a friend from the local machine — the token does that. It exists
 * as defence-in-depth on the capture-helper endpoint, which is only ever dialled
 * locally.
 */
export function isLoopbackAddress(address: string | undefined): boolean {
	if (!address) return false;
	return (
		address === "127.0.0.1" ||
		address === "::1" ||
		address === "::ffff:127.0.0.1" ||
		address.startsWith("127.")
	);
}

/**
 * Strip `token=…` out of anything on its way to a log. The capture helper is
 * handed its connect URL with the token in the query string, and helpers print
 * that URL on connect — which would otherwise put full host credentials into
 * app logs and into every bug report a user pastes them into.
 */
export function redactControlToken(text: string): string {
	return text.replace(/([?&]token=)[^\s&"']+/gi, "$1[redacted]");
}

/** Express guard for the host-only control API. */
export function requireControlToken(token: string): RequestHandler {
	return (req, res, next) => {
		if (controlTokensMatch(token, req.header(CONTROL_TOKEN_HEADER))) {
			next();
			return;
		}
		res.status(403).json({ error: "Forbidden" });
	};
}
