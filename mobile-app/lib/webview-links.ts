import { isSiteHostname } from "@discofish/protocol";

type NavigationRequest = { url: string; navigationType?: string };

export function isExternalLinkUrl(url: string): boolean {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	const hasCredentials = parsed.username !== "" || parsed.password !== "";
	if (parsed.protocol !== "https:" || hasCredentials || parsed.port !== "") {
		return false;
	}
	return isSiteHostname(parsed.hostname);
}

export function isExternalLinkClick(
	request: NavigationRequest,
	platform: string,
): boolean {
	const reportsNavigationType = platform !== "android";
	const userClicked =
		!reportsNavigationType || request.navigationType === "click";
	return userClicked && isExternalLinkUrl(request.url);
}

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
