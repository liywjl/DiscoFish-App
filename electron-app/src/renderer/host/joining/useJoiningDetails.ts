import { useCallback, useEffect, useState } from "react";
import type { HostInfo, P2PStatus } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";
import { errorMessage, readError } from "../requests/read-error";
import { buildBrowserUrl } from "./qr-display-links";

const ADDRESS_REFRESH_MS = 5000;
/** What the host reports while it has no network, which no other device can reach. */
const NO_NETWORK_ADDRESS = "localhost";

async function readJoiningDetails(signal: AbortSignal) {
	const [infoResponse, p2pResponse] = await Promise.all([
		hostFetch("/api/host/info", { signal }),
		hostFetch("/api/host/p2p", { signal }),
	]);
	if (!infoResponse.ok || !p2pResponse.ok)
		throw new Error("Could not load joining details. Try again.");
	const info = (await infoResponse.json()) as HostInfo;
	const p2p = (await p2pResponse.json()) as P2PStatus;
	return { browserUrl: buildBrowserUrl(info, import.meta.env.DEV), p2p };
}

async function readReachableBrowserUrl(signal: AbortSignal) {
	const response = await hostFetch("/api/host/info", { signal });
	if (!response.ok) return null;
	const info = (await response.json()) as HostInfo;
	return info.ip === NO_NETWORK_ADDRESS
		? null
		: buildBrowserUrl(info, import.meta.env.DEV);
}

async function requestAppPairing() {
	const response = await hostFetch("/api/host/p2p", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ enabled: true }),
	});
	if (!response.ok)
		throw new Error(await readError(response, "Could not enable app pairing."));
	return (await response.json()) as P2PStatus;
}

export function useJoiningDetails() {
	const [browserUrl, setBrowserUrl] = useState("");
	const [p2p, setP2p] = useState<P2PStatus | null>(null);
	const [loading, setLoading] = useState(true);
	const [enabling, setEnabling] = useState(false);
	const [error, setError] = useState("");

	const load = useCallback(() => {
		const controller = new AbortController();
		setLoading(true);
		setError("");
		readJoiningDetails(controller.signal)
			.then((details) => {
				if (controller.signal.aborted) return;
				setBrowserUrl(details.browserUrl);
				setP2p(details.p2p);
			})
			.catch((cause) => {
				if (!controller.signal.aborted)
					setError(errorMessage(cause, "Could not load joining details."));
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false);
			});
		return controller;
	}, []);

	useEffect(() => {
		const controller = load();
		return () => controller.abort();
	}, [load]);

	useEffect(() => {
		const controller = new AbortController();
		const refresh = async () => {
			const url = await readReachableBrowserUrl(controller.signal).catch(
				() => null,
			);
			if (url && !controller.signal.aborted) setBrowserUrl(url);
		};
		const timer = setInterval(refresh, ADDRESS_REFRESH_MS);
		return () => {
			clearInterval(timer);
			controller.abort();
		};
	}, []);

	async function enablePairing() {
		setEnabling(true);
		setError("");
		try {
			setP2p(await requestAppPairing());
		} catch (cause) {
			setError(errorMessage(cause, "Could not enable app pairing."));
		} finally {
			setEnabling(false);
		}
	}

	return {
		browserUrl,
		p2p,
		loading,
		enabling,
		error,
		retry: load,
		enablePairing,
	};
}
