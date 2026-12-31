import {
	type DriftControllerState,
	type DriftUpdateResult,
	updateDriftController,
} from "./drift-controller";

export const TARGET_DELAY_SECONDS = 1.5;
export const LATE_CHUNK_THRESHOLD_SECONDS = 0.25;
const MAX_CONTIGUOUS_GAP_SECONDS = 0.25;

export interface TimelinePlanInput {
	currentTime: number;
	targetTime: number;
	nextPlayTime: number;
	drift: DriftControllerState;
	isResyncAllowed: boolean;
	/** The frames before this chunk never came, so it doesn't join the queue. */
	followsBreak?: boolean;
}

interface TimelineTiming {
	latenessMs: number;
	timelineDriftMs: number;
}

export type TimelinePlan = TimelineTiming &
	(
		| { kind: "late" }
		| { kind: "resync"; drift: DriftUpdateResult }
		| { kind: "schedule"; startTime: number; drift: DriftUpdateResult }
	);

export function getMonotonicTimelineStartTime(
	currentTime: number,
	targetTime: number,
	nextPlayTime: number,
): number {
	// Once buffered, append sample-contiguously. Reapplying a moving clock
	// target to every chunk inserts tiny silent gaps whenever it moves forward.
	// The drift controller adjusts duration gradually to follow that target.
	// A target far past the queue is a real break in the audio: let the queue
	// play out and leave the silence on the timeline.
	const isQueued = Number.isFinite(nextPlayTime) && nextPlayTime > currentTime;
	if (isQueued && targetTime - nextPlayTime <= MAX_CONTIGUOUS_GAP_SECONDS) {
		return nextPlayTime;
	}
	return Math.max(...[currentTime, targetTime].filter(Number.isFinite));
}

export function planTimelineChunk({
	currentTime,
	targetTime,
	nextPlayTime,
	drift,
	isResyncAllowed,
	followsBreak = false,
}: TimelinePlanInput): TimelinePlan {
	const latenessSeconds = currentTime - targetTime;
	const timing: TimelineTiming = {
		latenessMs: Math.max(0, latenessSeconds * 1000),
		timelineDriftMs: (targetTime - currentTime) * 1000,
	};
	if (latenessSeconds > LATE_CHUNK_THRESHOLD_SECONDS) {
		return { kind: "late", ...timing };
	}

	// Stretching across a break would leave this listener early for up to a
	// minute, audibly apart from listeners who joined after it.
	const startTime =
		followsBreak && targetTime > nextPlayTime
			? Math.max(currentTime, targetTime)
			: getMonotonicTimelineStartTime(currentTime, targetTime, nextPlayTime);

	// Gradual drift correction. The signed error compares where this
	// chunk would land if appended to the queue with
	// where the shared timeline wants it (targetTime): positive =
	// playing late (speed up slightly), negative = gaps forming
	// (slow down slightly). The skew is capped at ±0.5%, which is
	// inaudible. Only large, sustained errors escalate to a (faded)
	// hard resync.
	const driftUpdate = updateDriftController(
		drift,
		(startTime - targetTime) * 1000,
	);
	if (driftUpdate.shouldHardResync && isResyncAllowed) {
		return { kind: "resync", drift: driftUpdate, ...timing };
	}
	return { kind: "schedule", startTime, drift: driftUpdate, ...timing };
}
