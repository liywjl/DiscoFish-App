// Host-controlled pages must stay on the loopback bridge origin.
export function bridgeOrigin(port: number): string {
	return `http://127.0.0.1:${port}`;
}

// WebViews use about:blank during teardown; all other URLs must match the bridge.
export function isBridgeUrl(url: string, port: number): boolean {
	if (url === "about:blank") {
		return true;
	}
	const expected = bridgeOrigin(port);
	if (!url.startsWith(`${expected}/`) && url !== expected) {
		return false;
	}
	// Check the parsed origin too, since browsers normalize URLs.
	try {
		return new URL(url).origin === expected;
	} catch {
		return false;
	}
}
