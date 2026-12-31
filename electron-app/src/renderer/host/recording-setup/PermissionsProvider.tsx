import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type {
	CapturePermissionStatus,
	SettingsDestination,
} from "../../../shared/permissions";
import { getHostBridge } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";
import { usePolling } from "../requests/usePolling";
import { type SystemInfo, useSystemInfo } from "../requests/useSystemInfo";
import {
	fetchPermissionStatus,
	sameStatus,
	unavailableStatus,
} from "./permissions-api";
import {
	PermissionsContext,
	type PermissionsState,
} from "./permissions-context";
import {
	readRecordingRequested,
	rememberRecordingRequested,
} from "./recording-requested-storage";

const PERMISSION_POLL_MS = 4000;
const FIRST_MACOS_WITH_SYSTEM_AUDIO_RECORDING = 14;

type CheckReason = "poll" | "manual" | "request";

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
	const [status, setStatus] = useState<CapturePermissionStatus>(() =>
		unavailableStatus(),
	);
	const [checking, setChecking] = useState(true);
	const [busy, setBusy] = useState(false);
	const [requested, setRequested] = useState(readRecordingRequested);
	const [settingsOpened, setSettingsOpened] = useState(false);
	const [issue, setIssue] = useState<string | null>(null);
	const [refreshKey, setRefreshKey] = useState(0);
	const [setupOpen, setSetupOpen] = useState(true);
	const systemInfo = useSystemInfo();
	const lastRecording = useRef<string | null>(null);
	const inFlight = useRef<Promise<void> | null>(null);
	const actionPending = useRef(false);
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const showStatus = useCallback((next: CapturePermissionStatus) => {
		setStatus((previous) => (sameStatus(previous, next) ? previous : next));
	}, []);

	const applyReading = useCallback(
		(next: CapturePermissionStatus) => {
			if (next.recording === "missing" && lastRecording.current === "granted")
				setSetupOpen(true);
			lastRecording.current = next.recording;
			showStatus(next);
		},
		[showStatus],
	);

	const runCheck = useCallback(
		async (reason: CheckReason) => {
			try {
				const reading = await fetchPermissionStatus({
					request: reason === "request",
				});
				if (!mounted.current) return;
				applyReading(reading.status);
				if (reason === "poll") return;
				if (reason === "request" && reading.ok) {
					setRequested(true);
					rememberRecordingRequested();
				}
				setIssue(null);
				setRefreshKey((key) => key + 1);
			} catch (error) {
				if (mounted.current)
					showStatus(
						unavailableStatus(
							errorMessage(error, "Could not check recording access."),
						),
					);
			}
		},
		[applyReading, showStatus],
	);

	const check = useCallback(
		function check({ reason }: { reason: CheckReason }): Promise<void> {
			if (!mounted.current) return Promise.resolve();
			const running = inFlight.current;
			if (running && reason === "poll") return running;
			if (running) return running.then(() => check({ reason }));
			const pending = runCheck(reason).finally(() => {
				inFlight.current = null;
				if (mounted.current) setChecking(false);
			});
			inFlight.current = pending;
			return pending;
		},
		[runCheck],
	);

	usePolling(() => check({ reason: "poll" }), {
		intervalMs: PERMISSION_POLL_MS,
		pauseWhenHidden: true,
		refreshOnFocus: true,
	});

	const runCheckAction = useCallback(
		async (reason: CheckReason) => {
			if (actionPending.current) return;
			actionPending.current = true;
			setBusy(true);
			try {
				await check({ reason });
			} finally {
				actionPending.current = false;
				if (mounted.current) setBusy(false);
			}
		},
		[check],
	);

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
			void check({ reason: "poll" });
		},
		[check, status.supported],
	);
	const showSetup = useCallback(() => setSetupOpen(true), []);
	const closeSetup = useCallback(() => setSetupOpen(false), []);
	const refresh = useCallback(() => runCheckAction("manual"), [runCheckAction]);
	const request = useCallback(
		() => runCheckAction("request"),
		[runCheckAction],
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
