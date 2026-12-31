import type { RequestHandler } from "express";

/**
 * One policy, two consumers.
 *
 * The desktop renderer gets its CSP from Electron's session (see
 * main/window/window.ts), which covers exactly one browser: the host window. Every
 * phone and laptop that opens the listener page is a *different* browser
 * talking to the Express server directly, and Electron's session header never
 * reaches them — so the same policy has to be sent on the wire as well.
 *
 * Keeping the string here means the two can't drift apart.
 *
 * `connect-src 'self'` is enough for the audio socket: makeWsUrl() always
 * derives ws:// (or wss://) from the page's own origin and port, including
 * through the P2P tunnel and the https rescue server.
 */
export const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	"script-src 'self' 'wasm-unsafe-eval'",
	// Tailwind and react-tooltip both write inline style attributes.
	"style-src 'self' 'unsafe-inline'",
	"connect-src 'self'",
	"img-src 'self' data:",
	"font-src 'self' data:",
	// The opus decoder runs in a worker created from a blob URL.
	"worker-src 'self' blob:",
	"child-src 'self' blob:",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
	"frame-ancestors 'none'",
].join("; ");

/**
 * Response headers for everything the Express server hands to a listener.
 * The listener page neither records nor locates anything — it only plays audio
 * out — so the device permissions are all denied outright.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
	"Content-Security-Policy": CONTENT_SECURITY_POLICY,
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"X-Frame-Options": "DENY",
	"Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=()",
	// Deliberately no Cache-Control: the renderer bundle is served over the LAN
	// (and over the P2P tunnel to phones on cellular), where re-downloading it on
	// every reconnect costs more than proxy caching could ever gain us here.
};

export function securityHeaders(): RequestHandler {
	return (_req, res, next) => {
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
			res.setHeader(name, value);
		}
		next();
	};
}
