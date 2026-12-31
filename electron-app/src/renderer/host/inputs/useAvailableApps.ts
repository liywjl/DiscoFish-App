import { useEffect, useRef, useState } from "react";
import type { CapturableApp } from "../../../shared/recorder-messages";
import { keepEqualItems } from "../requests/structural-equal";
import { usePolling } from "../requests/usePolling";
import { readAvailableApps } from "./available-apps";

const HELPER_MAX_WAIT_MS = 10000;
const HELPER_WAIT_POLL_MS = 500;
const STEADY_POLL_MS = 30000;

type AvailableAppsOptions = {
	blocked: boolean;
	refreshKey: number;
	reportError?: (message: string) => void;
};

export function useAvailableApps({
	blocked,
	refreshKey,
	reportError,
}: AvailableAppsOptions) {
	const [availableApps, setAvailableApps] = useState<CapturableApp[]>([]);
	const [isLoadingInputs, setIsLoadingInputs] = useState(true);
	const waitStartedAt = useRef(Date.now());
	const settled = useRef(false);

	const refreshApps = usePolling(
		async (signal) => {
			const reading = await readAvailableApps(signal);
			if (signal.aborted) return;
			if (reading.error) reportError?.(reading.error);
			setAvailableApps((previous) =>
				keepEqualItems(previous, reading.apps, (app) => app.id),
			);
			const waitedTooLong =
				Date.now() - waitStartedAt.current > HELPER_MAX_WAIT_MS;
			if (!reading.helperReady && !waitedTooLong) return;
			settled.current = true;
			setIsLoadingInputs(false);
		},
		{
			enabled: !blocked,
			// Linux lists an app's streams only while it plays, so a player started
			// a moment ago is the one thing the steady poll is sure to miss.
			refreshOnFocus: true,
			nextDelayMs: () =>
				settled.current ? STEADY_POLL_MS : HELPER_WAIT_POLL_MS,
		},
	);

	const permissionSession = blocked ? null : refreshKey;
	useEffect(() => {
		const wasSettled = settled.current;
		settled.current = false;
		if (permissionSession === null) {
			setAvailableApps([]);
			setIsLoadingInputs(false);
			return;
		}
		waitStartedAt.current = Date.now();
		setIsLoadingInputs(true);
		if (wasSettled) refreshApps();
	}, [permissionSession, refreshApps]);

	return { availableApps, isLoadingInputs, refreshApps };
}
