import { createQrDisplayUrl, type QrDisplayMode } from "@discofish/protocol";
import type { HostInfo } from "../../../shared/host-payloads";

export function buildBrowserUrl(info: HostInfo, development: boolean) {
	const port = development ? info.devUiPort : info.prodUiPort;
	const hostname = info.ip.includes(":") ? `[${info.ip}]` : info.ip;
	return `http://${hostname}:${port}/`;
}

export function needsAppPairing(mode: QrDisplayMode) {
	return mode !== "browser";
}

export function resolveDisplayUrl({
	mode,
	browserUrl,
	pairingCode,
}: {
	mode: QrDisplayMode;
	browserUrl: string;
	pairingCode: string | null;
}) {
	const needsApp = needsAppPairing(mode);
	if (needsApp && !pairingCode) return "";
	try {
		return createQrDisplayUrl({
			browserUrl: mode === "app" ? undefined : browserUrl,
			pairingCode: needsApp ? (pairingCode ?? undefined) : undefined,
		});
	} catch {
		// Invalid or unavailable host details must never produce a shareable link.
		return "";
	}
}
