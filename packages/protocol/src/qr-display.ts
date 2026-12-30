import { isPairingCode } from "./pairing.ts";
import { SITE_ORIGIN } from "./site.ts";

const QR_DISPLAY_URL = `${SITE_ORIGIN}/display`;

export type QrDisplayTargets = {
	browserUrl?: string;
	pairingCode?: string;
};

export type QrDisplayMode = "browser" | "app" | "both";

function isListenerUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return (
			value.length <= 512 &&
			(url.protocol === "http:" || url.protocol === "https:") &&
			!url.username &&
			!url.password &&
			url.pathname === "/" &&
			!url.search &&
			!url.hash
		);
	} catch {
		return false;
	}
}

export function parseQrDisplayHash(hash: string): QrDisplayTargets | null {
	if (hash.length > 2048) return null;
	const params = new URLSearchParams(hash.replace(/^#/, ""));
	const browserUrl = params.get("browser");
	const pairingCode = params.get("code");
	if (!browserUrl && !pairingCode) return null;
	if (params.getAll("browser").length > 1 || params.getAll("code").length > 1)
		return null;
	if (browserUrl !== null && !isListenerUrl(browserUrl)) return null;
	if (pairingCode !== null && !isPairingCode(pairingCode)) return null;
	return {
		browserUrl: browserUrl ?? undefined,
		pairingCode: pairingCode ?? undefined,
	};
}

export function createQrDisplayUrl(targets: QrDisplayTargets): string {
	const params = new URLSearchParams();
	if (targets.browserUrl) params.set("browser", targets.browserUrl);
	if (targets.pairingCode) params.set("code", targets.pairingCode);
	const hash = params.toString();
	if (!parseQrDisplayHash(hash))
		throw new Error("No valid joining details available.");
	return `${QR_DISPLAY_URL}#${hash}`;
}
