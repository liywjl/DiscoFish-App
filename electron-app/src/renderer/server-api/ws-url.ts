export function makeWsUrl(path: string) {
	// Follow the page origin, including Vite's WS proxy, HTTPS default ports,
	// and the mobile P2P bridge. A fixed port bypasses those transports.
	const url = new URL(path, window.location.href);
	url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
	return url.toString();
}
