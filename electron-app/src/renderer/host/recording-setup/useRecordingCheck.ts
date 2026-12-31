import { useCallback, useEffect, useRef, useState } from "react";
import type { CapturePermissionStatus } from "../../../shared/permissions";
import { errorMessage } from "../requests/read-error";
import { isStructurallyEqual } from "../requests/structural-equal";
import { usePolling } from "../requests/usePolling";
import { fetchPermissionStatus, unavailableStatus } from "./permissions-api";
import {
	readRecordingRequested,
	rememberRecordingRequested,
} from "./recording-requested-storage";

const PERMISSION_POLL_MS = 4000;

type CheckReason = "poll" | "manual" | "request";

interface RecordingCheckOptions {
	onAccessRevoked: () => void;
	onUserCheck: () => void;
}

export function useRecordingCheck({
	onAccessRevoked,
	onUserCheck,
}: RecordingCheckOptions) {
	const [status, setStatus] = useState<CapturePermissionStatus>(() =>
		unavailableStatus(),
	);
	const [checking, setChecking] = useState(true);
	const [busy, setBusy] = useState(false);
	const [requested, setRequested] = useState(readRecordingRequested);
	const [refreshKey, setRefreshKey] = useState(0);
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
		setStatus((previous) =>
			isStructurallyEqual(previous, next) ? previous : next,
		);
	}, []);

	const runCheck = useCallback(
		async (reason: CheckReason) => {
			try {
				const reading = await fetchPermissionStatus({
					request: reason === "request",
				});
				if (!mounted.current) return;
				const { recording } = reading.status;
				const isRevoked =
					recording === "missing" && lastRecording.current === "granted";
				if (isRevoked) onAccessRevoked();
				lastRecording.current = recording;
				showStatus(reading.status);
				if (reason === "poll") return;
				if (reason === "request" && reading.ok) {
					setRequested(true);
					rememberRecordingRequested();
				}
				onUserCheck();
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
		[showStatus, onAccessRevoked, onUserCheck],
	);

	const check = useCallback(
		function check(reason: CheckReason): Promise<void> {
			if (!mounted.current) return Promise.resolve();
			const running = inFlight.current;
			if (running && reason === "poll") return running;
			if (running) return running.then(() => check(reason));
			const pending = runCheck(reason).finally(() => {
				inFlight.current = null;
				if (mounted.current) setChecking(false);
			});
			inFlight.current = pending;
			return pending;
		},
		[runCheck],
	);

	usePolling(() => check("poll"), {
		intervalMs: PERMISSION_POLL_MS,
		pauseWhenHidden: true,
		refreshOnFocus: true,
	});

	const runUserCheck = useCallback(
		async (reason: CheckReason) => {
			if (actionPending.current) return;
			actionPending.current = true;
			setBusy(true);
			try {
				await check(reason);
			} finally {
				actionPending.current = false;
				if (mounted.current) setBusy(false);
			}
		},
		[check],
	);

	const recheck = useCallback(() => check("poll"), [check]);
	const refresh = useCallback(() => runUserCheck("manual"), [runUserCheck]);
	const request = useCallback(() => runUserCheck("request"), [runUserCheck]);

	return {
		status,
		checking,
		busy,
		requested,
		refreshKey,
		recheck,
		refresh,
		request,
	};
}
