import { useEffect, useState } from "react";
import { buildBrowserUrl } from "./qr-display-links";
import { useHostInfo } from "./useHostInfo";
import type { P2PHost } from "./useP2PHost";

const LOAD_ERROR = "Could not load joining details. Try again.";
/** What the host reports while it has no network, which no other device can reach. */
const NO_NETWORK_ADDRESS = "localhost";

export function useDisplayJoining(pairing: P2PHost) {
	const hostInfo = useHostInfo();
	const [browserUrl, setBrowserUrl] = useState("");
	const { status, reload } = pairing;

	useEffect(() => {
		void reload();
	}, [reload]);

	useEffect(() => {
		if (!hostInfo.info) return;
		const latest = buildBrowserUrl(hostInfo.info, import.meta.env.DEV);
		const isUnreachable = hostInfo.info.ip === NO_NETWORK_ADDRESS;
		setBrowserUrl((current) => (isUnreachable && current ? current : latest));
	}, [hostInfo.info]);

	const isPairingMissing = !status && Boolean(pairing.error);
	const isAddressMissing = hostInfo.isLoaded && !hostInfo.info;
	const error =
		isPairingMissing || isAddressMissing ? LOAD_ERROR : pairing.error;
	const loading = !error && (!status || !hostInfo.isLoaded);

	function retry() {
		hostInfo.refresh();
		void reload();
	}

	return { browserUrl, loading, error, retry };
}
