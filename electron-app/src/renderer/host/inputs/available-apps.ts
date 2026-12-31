import type { CapturableApp } from "../../../shared/recorder-messages";
import { hostFetch } from "../../server-api/host-api";
import { APP_NAME, shouldExcludeApp } from "./app-filters";

export type AppsReading = {
	apps: CapturableApp[];
	helperReady: boolean;
	error?: string;
};

type AppsResponse = {
	error?: string;
	apps?: CapturableApp[];
};

function isShareableApp(app: CapturableApp) {
	return (
		app.appName !== APP_NAME && !shouldExcludeApp(app.appName, app.bundleId)
	);
}

export async function readAvailableApps(
	signal: AbortSignal,
): Promise<AppsReading> {
	try {
		const response = await hostFetch("/api/host/apps", { signal });
		const data = (await response.json()) as AppsResponse;
		const apps = (data.apps ?? []).filter(isShareableApp);
		if (!response.ok)
			return {
				apps,
				helperReady: true,
				error: data.error || "Could not load audio sources. Check again.",
			};
		return { apps, helperReady: true };
	} catch {
		return { apps: [], helperReady: false };
	}
}
