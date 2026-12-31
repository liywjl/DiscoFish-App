import type { WindowInfo } from "../../shared/host-payloads";
import { APP_NAME, shouldExcludeApp } from "./app-filters";
import { hostFetch } from "./host-api";

export type WindowsReading = {
	windows: WindowInfo[];
	helperReady: boolean;
	error?: string;
};

type WindowsResponse = {
	error?: string;
	windows?: WindowInfo[];
	helperConnected?: boolean;
};

function isShareableWindow(window: WindowInfo) {
	return (
		window.ownerAppName !== APP_NAME &&
		!shouldExcludeApp(window.ownerAppName, window.bundleId)
	);
}

export async function readAvailableWindows(
	signal: AbortSignal,
): Promise<WindowsReading> {
	try {
		const response = await hostFetch("/api/host/windows", { signal });
		const data = (await response.json()) as WindowsResponse;
		const windows = (data.windows ?? []).filter(isShareableWindow);
		if (!response.ok)
			return {
				windows,
				helperReady: true,
				error: data.error || "Could not load audio sources. Check again.",
			};
		return { windows, helperReady: data.helperConnected === true };
	} catch {
		return { windows: [], helperReady: false };
	}
}
