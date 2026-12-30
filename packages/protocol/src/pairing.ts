import { SITE_ORIGIN } from "./site.ts";

const PAIRING_CODE = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{52}$/;
const DEEP_LINK_PREFIX = "discofish://pair?code=";
const APP_PAGE_PATH = "/app";
const PAGES_WITH_PAIRING_CODE = [APP_PAGE_PATH, "/display"];
const HTTPS_LINK = /^https:\/\//i;

export function isPairingCode(value: string): boolean {
	return PAIRING_CODE.test(value);
}

export function pairingDeepLink(code: string): string {
	return `${DEEP_LINK_PREFIX}${code}`;
}

export function isPairingDeepLink(link: string): boolean {
	return link.toLowerCase().startsWith(DEEP_LINK_PREFIX);
}

export function appPairingUrl(code: string): string {
	return `${SITE_ORIGIN}${APP_PAGE_PATH}#code=${code}`;
}

export function readHashPairingCode(
	hash: string,
	parameter = "code",
): string | null {
	const code = new URLSearchParams(hash.slice(1)).get(parameter);
	return code !== null && isPairingCode(code) ? code : null;
}

function codeFromSitePairingUrl(link: string): string {
	try {
		const url = new URL(link);
		const hasPairingCode =
			url.origin === SITE_ORIGIN &&
			PAGES_WITH_PAIRING_CODE.includes(url.pathname);
		if (!hasPairingCode) return "";
		return new URLSearchParams(url.hash.slice(1)).get("code") ?? "";
	} catch {
		return "";
	}
}

function pairingCandidate(input: string): string {
	if (isPairingDeepLink(input)) {
		return input.slice(DEEP_LINK_PREFIX.length).trim();
	}
	if (HTTPS_LINK.test(input)) return codeFromSitePairingUrl(input);
	return input;
}

// Router parameters reach this untyped: a repeated ?code= arrives as a list.
export function extractPairingCode(input: unknown): string | null {
	if (typeof input !== "string") return null;
	const candidate = pairingCandidate(input.trim());
	return isPairingCode(candidate) ? candidate : null;
}
