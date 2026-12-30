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
