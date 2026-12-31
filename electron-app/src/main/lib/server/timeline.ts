import type { TimelineKind } from "../../../shared/timeline-protocol";
import { SAMPLE_RATE } from "./audio-config";

export function getTimelineKey(kind: TimelineKind, id: string): string {
	return `${kind}:${id}`;
}

export type TimelineCounter = {
	originMs: number;
	nextFrame: number;
	lastClaimAtMs: number;
	lastClaimFrames: number;
	wasLate: boolean;
	sawGap: boolean;
};

export type TimelineClaim = {
	firstFrameIndex: number;
	serverTimeMs: number;
};

// Every listener converts a frame index to a time from the first packet it
// sees, so one timeline must map each index to one time, whoever is listening
// and however long ago they joined. Time that passes without frames (a paused
// capture, no subscribers, a slow sample clock) therefore moves the index on.
const MAX_LATENESS_MS = 100;
// A pause leaves a hole that frames can't fill, so the whole lateness is skipped.
// Slow drift has no such hole: skipping 100ms would make one for every listener,
// so it moves on by less than listeners' drift correction will notice.
const GAP_MS = 50;
const DRIFT_STEP_MS = 10;

function frameTimeMs(counter: TimelineCounter, frame: number): number {
	return counter.originMs + (frame / SAMPLE_RATE) * 1000;
}

function latenessMs(counter: TimelineCounter, nowMs: number): number {
	return nowMs - frameTimeMs(counter, counter.nextFrame);
}

export function packetMs(frameCount: number): number {
	return (frameCount / SAMPLE_RATE) * 1000;
}

// A stalled host delivers its backlog in a burst and catches up by itself. Late
// packets still arriving at about real-time pace mean those frames never came.
export function isRealTimePace(
	previousAtMs: number,
	previousFrames: number,
	nowMs: number,
): boolean {
	return nowMs - previousAtMs >= packetMs(previousFrames) / 2;
}

function cameAfterGap(counter: TimelineCounter, nowMs: number): boolean {
	return (
		nowMs - counter.lastClaimAtMs > packetMs(counter.lastClaimFrames) + GAP_MS
	);
}

// Whether the next packet could be a pause's first or a stall's backlog. Only
// the packet after it can tell, so callers hold this one until it arrives.
export function startsAfterGap(
	counters: Map<string, TimelineCounter>,
	key: string,
	nowMs: number,
): boolean {
	const counter = counters.get(key);
	if (!counter || counter.wasLate) return false;
	return (
		latenessMs(counter, nowMs) > MAX_LATENESS_MS && cameAfterGap(counter, nowMs)
	);
}

function skipFramesThatNeverCame(counter: TimelineCounter, nowMs: number) {
	const lateness = latenessMs(counter, nowMs);
	if (lateness <= MAX_LATENESS_MS) {
		counter.wasLate = false;
		counter.sawGap = false;
		return;
	}
	if (cameAfterGap(counter, nowMs)) {
		counter.sawGap = true;
	}
	const arrivingInRealTime = isRealTimePace(
		counter.lastClaimAtMs,
		counter.lastClaimFrames,
		nowMs,
	);
	if (counter.wasLate && arrivingInRealTime) {
		const skipMs = counter.sawGap ? lateness : DRIFT_STEP_MS;
		counter.nextFrame += Math.round((skipMs / 1000) * SAMPLE_RATE);
		counter.wasLate = false;
		counter.sawGap = false;
		return;
	}
	counter.wasLate = true;
}

function skipToWallClock(counter: TimelineCounter, nowMs: number) {
	const lateness = latenessMs(counter, nowMs);
	if (lateness > 0) {
		counter.nextFrame += Math.round((lateness / 1000) * SAMPLE_RATE);
	}
	counter.wasLate = false;
	counter.sawGap = false;
}

function counterFor(
	counters: Map<string, TimelineCounter>,
	key: string,
	nowMs: number,
): TimelineCounter {
	let counter = counters.get(key);
	if (!counter) {
		counter = {
			originMs: nowMs,
			nextFrame: 0,
			lastClaimAtMs: nowMs,
			lastClaimFrames: 0,
			wasLate: false,
			sawGap: false,
		};
		counters.set(key, counter);
	}
	return counter;
}

function claimNextFrames(
	counter: TimelineCounter,
	frameCount: number,
	nowMs: number,
): TimelineClaim {
	const firstFrameIndex = counter.nextFrame;
	counter.nextFrame += Math.max(0, frameCount);
	counter.lastClaimAtMs = nowMs;
	counter.lastClaimFrames = Math.max(0, frameCount);
	return {
		firstFrameIndex,
		serverTimeMs: frameTimeMs(counter, firstFrameIndex),
	};
}

export function claimTimelineFrames(
	counters: Map<string, TimelineCounter>,
	key: string,
	frameCount: number,
	nowMs: number,
): TimelineClaim {
	const counter = counterFor(counters, key, nowMs);
	skipFramesThatNeverCame(counter, nowMs);
	return claimNextFrames(counter, frameCount, nowMs);
}

export function claimTimelineFramesAfterPause(
	counters: Map<string, TimelineCounter>,
	key: string,
	frameCount: number,
	nowMs: number,
): TimelineClaim {
	const counter = counterFor(counters, key, nowMs);
	skipToWallClock(counter, nowMs);
	return claimNextFrames(counter, frameCount, nowMs);
}

export function resetTimelineCounter(
	counters: Map<string, TimelineCounter>,
	kind: TimelineKind,
	id: string,
): void {
	counters.delete(getTimelineKey(kind, id));
}
