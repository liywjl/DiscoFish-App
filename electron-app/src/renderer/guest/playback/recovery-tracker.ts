const AUTO_RECOVERY_WINDOW_MS = 8000;
const AUTO_RECOVERY_FAILURE_THRESHOLD = 3;
const AUTO_RECOVERY_COOLDOWN_MS = 3000;

export interface RecoveryTracker {
	recordFailure(nowMs: number): boolean;
	markRecovered(nowMs: number): void;
	isResyncAllowed(nowMs: number): boolean;
	clear(): void;
}

export function createRecoveryTracker(): RecoveryTracker {
	let failureTimesMs: number[] = [];
	let lastRecoveryAtMs = -Infinity;

	function isCooledDown(nowMs: number) {
		return nowMs - lastRecoveryAtMs >= AUTO_RECOVERY_COOLDOWN_MS;
	}

	return {
		recordFailure(nowMs) {
			failureTimesMs = [...failureTimesMs, nowMs].filter(
				(atMs) => nowMs - atMs <= AUTO_RECOVERY_WINDOW_MS,
			);
			const isRecoveryDue =
				failureTimesMs.length >= AUTO_RECOVERY_FAILURE_THRESHOLD &&
				isCooledDown(nowMs);
			if (isRecoveryDue) failureTimesMs = [];
			return isRecoveryDue;
		},
		markRecovered(nowMs) {
			lastRecoveryAtMs = nowMs;
		},
		isResyncAllowed: isCooledDown,
		clear() {
			failureTimesMs = [];
			lastRecoveryAtMs = -Infinity;
		},
	};
}
