import { pairingDeepLink, readHashPairingCode } from "@discofish/protocol";

export function partyShareUrl(
	location: Pick<Location, "hostname" | "origin" | "pathname" | "hash">,
): string | null {
	const isLoopback =
		location.hostname === "localhost" ||
		location.hostname === "[::1]" ||
		location.hostname.startsWith("127.");
	if (!isLoopback) return location.origin + location.pathname;

	// The app supplies its session code in a fragment, which stays on the phone.
	const code = readHashPairingCode(location.hash, "pairingCode");
	return code ? pairingDeepLink(code) : null;
}
