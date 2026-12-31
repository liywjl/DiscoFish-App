import { useEffect, useRef, useState } from "react";
import type { WindowInfo } from "../../shared/recorder-messages";
import { readAvailableWindows } from "../lib/available-windows";
import { keepEqualItems } from "../lib/structural-equal";
import { usePolling } from "./usePolling";

const HELPER_MAX_WAIT_MS = 10000;
const HELPER_WAIT_POLL_MS = 500;
const STEADY_POLL_MS = 30000;

type AvailableWindowsOptions = {
	blocked: boolean;
	refreshKey: number;
	reportError?: (message: string) => void;
};

export function useAvailableWindows({
	blocked,
	refreshKey,
	reportError,
}: AvailableWindowsOptions) {
	const [availableWindows, setAvailableWindows] = useState<WindowInfo[]>([]);
	const [isLoadingInputs, setIsLoadingInputs] = useState(true);
	const waitStartedAt = useRef(Date.now());
	const settled = useRef(false);

	const refreshWindows = usePolling(
		async (signal) => {
			const reading = await readAvailableWindows(signal);
			if (signal.aborted) return;
			if (reading.error) reportError?.(reading.error);
			setAvailableWindows((previous) =>
				keepEqualItems(previous, reading.windows, (window) => window.windowID),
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
			setAvailableWindows([]);
			setIsLoadingInputs(false);
			return;
		}
		waitStartedAt.current = Date.now();
		setIsLoadingInputs(true);
		if (wasSettled) refreshWindows();
	}, [permissionSession, refreshWindows]);

	return { availableWindows, isLoadingInputs, refreshWindows };
}
