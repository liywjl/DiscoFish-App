import { type ReactNode, useMemo, useState } from "react";
import type { HostInfo } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";
import { usePolling } from "../requests/usePolling";
import { HostInfoContext } from "./useHostInfo";

// The host's address changes when it joins or moves between networks, and a link
// or QR code left on the old one stops new listeners joining.
const ADDRESS_POLL_MS = 5000;

export function HostInfoProvider({ children }: { children: ReactNode }) {
	const [info, setInfo] = useState<HostInfo | null>(null);
	const [isLoaded, setIsLoaded] = useState(false);

	const refresh = usePolling(
		async (signal) => {
			try {
				const response = await hostFetch("/api/host/info", { signal });
				if (!response.ok || signal.aborted) return;
				const next = (await response.json()) as HostInfo;
				setInfo((current) => (current?.ip === next.ip ? current : next));
			} finally {
				if (!signal.aborted) setIsLoaded(true);
			}
		},
		{ intervalMs: ADDRESS_POLL_MS, refreshOnFocus: true },
	);

	const value = useMemo(
		() => ({ info, isLoaded, refresh }),
		[info, isLoaded, refresh],
	);

	return (
		<HostInfoContext.Provider value={value}>
			{children}
		</HostInfoContext.Provider>
	);
}
