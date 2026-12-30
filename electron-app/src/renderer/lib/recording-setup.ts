import type { PermissionsState } from "./permissions-context";

export type RecordingAction = {
	label: string;
	hint: string;
	statusLabel: string;
	run: () => Promise<void>;
};

export function needsRecordingSetup(permissions: PermissionsState): boolean {
	return permissions.blocked || Boolean(permissions.issue);
}

export function isAccessCheckUnavailable(
	permissions: PermissionsState,
): boolean {
	return permissions.status.recording === "unavailable";
}

function hasCaptureFailure(permissions: PermissionsState): boolean {
	return (
		permissions.status.recording === "granted" && Boolean(permissions.issue)
	);
}

export function needsAudioRepair(permissions: PermissionsState): boolean {
	return (
		isAccessCheckUnavailable(permissions) || hasCaptureFailure(permissions)
	);
}

function needsAccessRequest(permissions: PermissionsState): boolean {
	const hasAskedBefore = permissions.requested || permissions.settingsOpened;
	return !hasAskedBefore && permissions.status.recording === "missing";
}

export function recordingAction(
	permissions: PermissionsState,
): RecordingAction {
	if (isAccessCheckUnavailable(permissions)) {
		return {
			label: "Restart DiscoFish",
			hint: "Restarting pauses any active broadcast.",
			statusLabel: "Access check unavailable",
			run: permissions.restart,
		};
	}
	if (hasCaptureFailure(permissions)) {
		return {
			label: "Retry audio setup",
			hint: "Try loading your audio sources again.",
			statusLabel: "Capture needs attention",
			run: permissions.refresh,
		};
	}
	if (needsAccessRequest(permissions)) {
		return {
			label: "Request access",
			hint: "Opens the macOS permission prompt.",
			statusLabel: "Permission needed",
			run: permissions.request,
		};
	}
	return {
		label: "Open System Settings",
		hint: "Turn on DiscoFish. We’ll check automatically.",
		statusLabel: "Permission needed",
		run: () => permissions.openSettings("recording"),
	};
}

export function waitingHint(permissions: PermissionsState): string {
	return needsAccessRequest(permissions)
		? "Respond to the macOS prompt."
		: "Checking audio setup…";
}
