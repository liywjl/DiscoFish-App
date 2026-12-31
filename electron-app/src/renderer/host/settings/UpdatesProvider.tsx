import { type ReactNode, useCallback, useMemo, useState } from "react";
import type { UpdateStatus } from "../../../shared/updates";
import { getHostBridge } from "../../server-api/host-api";
import { usePolling } from "../requests/usePolling";
import { UpdatesContext } from "./updates-context";

const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function UpdatesProvider({ children }: { children: ReactNode }) {
	const [status, setStatus] = useState<UpdateStatus | null>(null);
	const [checking, setChecking] = useState(false);
	const checkForUpdates = useCallback(async () => {
		const check = getHostBridge()?.checkForUpdates;
		if (!check) return;
		setChecking(true);
		try {
			setStatus(await check());
		} catch {
			setStatus((current) => ({
				version: "",
				supported: true,
				lastUpdateCheckAt: null,
				update: null,
				...current,
				error: "Couldn’t check for updates. Try again later.",
			}));
		} finally {
			setChecking(false);
		}
	}, []);

	usePolling(checkForUpdates, { intervalMs: UPDATE_CHECK_INTERVAL_MS });
	const value = useMemo(
		() => ({ status, checking, checkForUpdates }),
		[status, checking, checkForUpdates],
	);

	return (
		<UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>
	);
}
