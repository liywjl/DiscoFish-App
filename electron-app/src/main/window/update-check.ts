import { isSiteHostname, SITE_HOST } from "@discofish/protocol";
import { app, shell } from "electron";
import { z } from "zod";
import type { UpdateInfo, UpdateStatus } from "../../shared/updates";

const UPDATE_CHECK_URL = `https://${SITE_HOST}/api/updates/check`;

/**
 * Hosts a download link is allowed to point at. The link goes straight to
 * shell.openExternal, so "any https:// URL the update API happens to return"
 * makes whoever can answer for that API — or spoof it — able to open an
 * arbitrary page on the user's machine. Pin it instead.
 */
function isTrustedDownloadUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== "https:") return false;
	return isSiteHostname(url.hostname);
}

/**
 * Map Electron's platform/arch onto the release platform ids the website's
 * update API understands.
 */
export function releasePlatform(
	platform: NodeJS.Platform = process.platform,
	arch: string = process.arch,
): string | null {
	if (platform === "darwin")
		return arch === "arm64" ? "macos-arm64" : "macos-x64";
	if (platform === "win32") return "windows";
	if (platform === "linux") return "linux";
	return null;
}

const updateResponse = z.discriminatedUnion("updateAvailable", [
	z.object({ updateAvailable: z.literal(false) }),
	z.object({
		updateAvailable: z.literal(true),
		latestVersion: z.string(),
		downloadUrl: z.string().refine(isTrustedDownloadUrl),
		releaseNotes: z.string().nullable().catch(null),
	}),
]);

export function parseUpdateResponse(body: unknown): UpdateInfo | null {
	const response = updateResponse.parse(body);
	if (!response.updateAvailable) return null;
	const { latestVersion, downloadUrl, releaseNotes } = response;
	return { latestVersion, downloadUrl, releaseNotes };
}

let availableUpdate: UpdateInfo | null = null;
let lastUpdateCheckAt: number | null = null;
let pendingCheck: Promise<UpdateStatus> | null = null;

async function fetchUpdateStatus(): Promise<UpdateStatus> {
	const platform = releasePlatform();
	const status: UpdateStatus = {
		version: app.getVersion(),
		supported: app.isPackaged && platform !== null,
		lastUpdateCheckAt,
		update: availableUpdate,
		error: null,
	};
	if (!status.supported) return status;

	try {
		const url = `${UPDATE_CHECK_URL}?version=${encodeURIComponent(app.getVersion())}&platform=${platform}`;
		const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
		if (!res.ok) throw new Error("Update check failed");
		const update = parseUpdateResponse(await res.json());
		availableUpdate = update;
		lastUpdateCheckAt = Date.now();
		return { ...status, update, lastUpdateCheckAt };
	} catch {
		return { ...status, error: "Couldn’t check for updates. Try again later." };
	}
}

export function checkForUpdates(): Promise<UpdateStatus> {
	if (!pendingCheck) {
		pendingCheck = fetchUpdateStatus().finally(() => {
			pendingCheck = null;
		});
	}
	return pendingCheck;
}

export async function openUpdateDownload(): Promise<void> {
	if (!availableUpdate) throw new Error("No update is available.");
	await shell.openExternal(availableUpdate.downloadUrl);
}
