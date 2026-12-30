import { extractPairingCode } from "@discofish/protocol";
import { useURL } from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";

export function usePairingDeepLink(
	onPairingCode: (pairingCode: string) => void,
) {
	// /pair forwards cold-start links; useURL handles links while the app is open.
	const deepLink = useURL();
	const { code: linkedCode } = useLocalSearchParams<{ code?: string }>();
	const handledLink = useRef<string | null>(null);

	useEffect(() => {
		const link = linkedCode ?? deepLink;
		if (!link || handledLink.current === link) return;
		handledLink.current = link;
		const pairingCode = extractPairingCode(link);
		if (pairingCode) onPairingCode(pairingCode);
	}, [deepLink, linkedCode, onPairingCode]);
}
