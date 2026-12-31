import { type ReactNode, useCallback, useMemo, useState } from "react";
import type {
	CapturePermissionStatus,
	SettingsDestination,
} from "../../../shared/permissions";
import { getHostBridge } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";
import { type SystemInfo, useSystemInfo } from "../requests/useSystemInfo";
import {
	PermissionsContext,
	type PermissionsState,
} from "./permissions-context";
import { useRecordingCheck } from "./useRecordingCheck";

const FIRST_MACOS_WITH_SYSTEM_AUDIO_RECORDING = 14;

function recordingSettingsTitle(info: SystemInfo | null) {
	const olderMacOS =
		info?.platform === "darwin" &&
		Number.parseInt(info.macOSVersion, 10) <
			FIRST_MACOS_WITH_SYSTEM_AUDIO_RECORDING;
	return olderMacOS ? "Screen Recording" : "Screen & System Audio Recording";
}

function isBlocked(checking: boolean, status: CapturePermissionStatus) {
	return checking || (status.supported && status.recording !== "granted");
}

export function PermissionsProvider({ children }: { children: ReactNode }) {
	const [settingsOpened, setSettingsOpened] = useState(false);
	const [issue, setIssue] = useState<string | null>(null);
	const [setupOpen, setSetupOpen] = useState(true);
	const systemInfo = useSystemInfo();

	const showSetup = useCallback(() => setSetupOpen(true), []);
	const closeSetup = useCallback(() => setSetupOpen(false), []);
	const clearIssue = useCallback(() => setIssue(null), []);

	const {
		status,
		checking,
		busy,
		requested,
		refreshKey,
		recheck,
		refresh,
		request,
	} = useRecordingCheck({
		onAccessRevoked: showSetup,
		onUserCheck: clearIssue,
	});

	const openSettings = useCallback(async (destination: SettingsDestination) => {
		try {
			const open = getHostBridge()?.openSettings;
			if (!open)
				throw new Error(
					"Open System Settings from the Apple menu, then follow the steps shown here.",
				);
			await open(destination);
			if (destination === "recording") setSettingsOpened(true);
		} catch (error) {
			setIssue(errorMessage(error, "Could not open System Settings."));
		}
	}, []);

	const restart = useCallback(async () => {
		try {
			const action = getHostBridge()?.restart;
			if (!action)
				throw new Error("Quit and reopen DiscoFish to apply the change.");
			await action();
		} catch (error) {
			setIssue(errorMessage(error, "Could not restart DiscoFish."));
		}
	}, []);

	const reportError = useCallback(
		(message: string) => {
			// Only macOS has permissions to fix. Elsewhere this would offer a Mac setup
			// with a button that can't work, for a failure already shown as a banner.
			if (!status.supported) return;
			setIssue(message);
			setSetupOpen(true);
			void recheck();
		},
		[recheck, status.supported],
	);

	const value = useMemo<PermissionsState>(
		() => ({
			status,
			checking,
			busy,
			requested,
			settingsOpened,
			blocked: isBlocked(checking, status),
			issue,
			development: systemInfo ? !systemInfo.packaged : false,
			settingsTitle: recordingSettingsTitle(systemInfo),
			refreshKey,
			setupOpen,
			showSetup,
			closeSetup,
			refresh,
			request,
			openSettings,
			restart,
			reportError,
		}),
		[
			status,
			checking,
			busy,
			requested,
			settingsOpened,
			issue,
			systemInfo,
			refreshKey,
			setupOpen,
			showSetup,
			closeSetup,
			refresh,
			request,
			openSettings,
			restart,
			reportError,
		],
	);

	return (
		<PermissionsContext.Provider value={value}>
			{children}
		</PermissionsContext.Provider>
	);
}
