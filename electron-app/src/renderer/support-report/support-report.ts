import {
	createSupportReport,
	type SupportEnvironment,
	type SupportSource,
	type SupportSymptom,
	sanitizeSnapshot,
	sanitizeSource,
} from "@discofish/protocol";
import { version } from "../../../package.json";
import { getHostBridge, hostFetch } from "../server-api/host-api";
import { listenerDiagnostics } from "./diagnostics";

const HOST_REPORT_TIMEOUT_MS = 3000;
const DOWNLOAD_URL_LIFETIME_MS = 1000;

function browserEnvironment(): SupportEnvironment {
	const userAgent = navigator.userAgent;
	const engines = [
		[/Firefox\/(\d+)/, "firefox"],
		[/(?:Chrome|Chromium)\/(\d+)/, "chromium"],
		[/Version\/(\d+).*Safari/, "webkit"],
	] as const;
	const engine = engines.find(([pattern]) => pattern.test(userAgent));
	let platform = "unknown";
	if (/Android/.test(userAgent)) platform = "android";
	else if (/iPhone|iPad/.test(userAgent)) platform = "ios";
	else if (/Windows/.test(userAgent)) platform = "win32";
	else if (/Macintosh/.test(userAgent)) platform = "darwin";
	else if (/Linux/.test(userAgent)) platform = "linux";
	return {
		appVersion: version,
		platform,
		osVersion: "unknown",
		architecture: "unknown",
		runtime: engine?.[1] ?? "unknown",
		runtimeVersion: engine?.[0].exec(userAgent)?.[1] ?? "unknown",
	};
}
export function listenerSupportSource(): SupportSource {
	return {
		role: "listener",
		availability: "available",
		environment: browserEnvironment(),
		snapshot: sanitizeSnapshot(listenerDiagnostics.snapshot()),
	};
}
export async function collectSupportReport(symptom: SupportSymptom) {
	const sources: SupportSource[] = [listenerSupportSource()];
	if (getHostBridge()?.controlToken) {
		try {
			const response = await hostFetch("/api/host/support", {
				signal: AbortSignal.timeout(HOST_REPORT_TIMEOUT_MS),
			});
			if (!response.ok) throw new Error("Host diagnostics unavailable");
			const source = sanitizeSource(await response.json());
			if (source.role !== "host") throw new Error("Invalid host source");
			sources.push(source);
		} catch {
			sources.push({ role: "host", availability: "unavailable" });
		}
	} else sources.push({ role: "host", availability: "not-collected" });
	return createSupportReport(sources, symptom);
}
export function downloadSupportReport(text: string, reportId: string) {
	const url = URL.createObjectURL(
		new Blob([text], { type: "application/json" }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = `discofish-report-${reportId}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}
