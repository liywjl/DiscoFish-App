import {
	type ClockEstimate,
	calculateChunkServerTimeMs,
	calculateTimelineTargetTime,
	type TimelineAnchor,
} from "../../../shared/timeline-clock";
import { createContextClock } from "./context-clock";
import {
	createDriftControllerState,
	type DriftUpdateResult,
} from "./drift-controller";
import {
	createMicroResamplerState,
	finishResampling,
	resampleInterleaved,
} from "./micro-resampler";
import type { TimelineChunk } from "./timeline-chunk-accumulator";
import { planTimelineChunk, type TimelinePlan } from "./timeline-plan";

export interface TimelineReadings {
	driftMs: number;
	lastChunkLatenessMs: number;
	misses: number;
	playbackRate: number;
	isCorrecting: boolean;
	scheduleErrorMs: number;
}

export interface TimelineChunkContext {
	currentTime: number;
	nowMs: number;
	estimate: ClockEstimate;
	targetDelaySeconds: number;
	nextPlayTime: number;
	isResyncAllowed: boolean;
}

type TimelineChunkPlan = TimelinePlan | { kind: "untimed" };

export interface TimelineSync {
	readonly readings: Readonly<TimelineReadings>;
	planChunk(
		chunk: TimelineChunk,
		context: TimelineChunkContext,
	): TimelineChunkPlan;
	prepareSamples(
		samples: Float32Array,
		channels: number,
		playbackRate: number,
		firstFrameIndex: number,
	): Float32Array;
	observeContextClock(currentTime: number, nowMs: number): void;
	recordMiss(): void;
	restartTracking(): void;
	reset(): void;
}

// Smaller jumps are the host's clock adjustments, with the audio still continuous.
const RESAMPLER_GAP_FRAMES = 720;

function createReadings(misses = 0): TimelineReadings {
	return {
		driftMs: 0,
		lastChunkLatenessMs: 0,
		misses,
		playbackRate: 1,
		isCorrecting: false,
		scheduleErrorMs: 0,
	};
}

// The host skips about 10ms now and then to follow a slow sample clock. Drift
// correction absorbs that inaudibly, where starting at the target leaves a hole.
const MIN_BREAK_FRAMES = 720;

export function createTimelineSync(): TimelineSync {
	const contextClock = createContextClock();
	let anchors = new Map<string, TimelineAnchor>();
	let nextFrames = new Map<string, number>();
	let drift = createDriftControllerState();
	let resampler = createMicroResamplerState();
	let nextFrameIndex: number | null = null;
	let readings = createReadings();

	function anchorFor({ key, timeline }: TimelineChunk): TimelineAnchor {
		const existing = anchors.get(key);
		if (existing) return existing;
		const anchor = {
			firstFrameIndex: timeline.firstFrameIndex,
			serverTimeMs: timeline.serverTimeMs,
			sampleRate: timeline.sampleRate,
		};
		anchors.set(key, anchor);
		return anchor;
	}

	function followsBreak({ key, timeline }: TimelineChunk): boolean {
		const expected = nextFrames.get(key);
		nextFrames.set(key, timeline.firstFrameIndex + timeline.frameCount);
		if (expected === undefined) return false;
		const skippedFrames = timeline.firstFrameIndex - expected;
		return Math.abs(skippedFrames) >= MIN_BREAK_FRAMES;
	}

	function applyDrift(update: DriftUpdateResult) {
		drift = update.state;
		readings.playbackRate = update.playbackRate;
		readings.isCorrecting = update.isCorrecting;
		readings.scheduleErrorMs = update.smoothedErrorMs;
	}

	function restartTracking() {
		anchors = new Map();
		nextFrames = new Map();
		drift = createDriftControllerState();
		resampler = createMicroResamplerState();
		nextFrameIndex = null;
		readings = createReadings(readings.misses);
	}

	return {
		get readings() {
			return readings;
		},
		planChunk(chunk, context) {
			const targetTime = calculateTimelineTargetTime({
				audioContextCurrentTime: contextClock.currentTimeAt(
					context.currentTime,
					context.nowMs,
				),
				clientNowMs: context.nowMs,
				chunkServerTimeMs: calculateChunkServerTimeMs(
					chunk.timeline.firstFrameIndex,
					anchorFor(chunk),
				),
				clockEstimate: context.estimate,
				targetDelaySeconds: context.targetDelaySeconds,
			});
			if (targetTime === null) return { kind: "untimed" };

			const plan = planTimelineChunk({
				...context,
				targetTime,
				drift,
				followsBreak: followsBreak(chunk),
			});
			readings.lastChunkLatenessMs = plan.latenessMs;
			readings.driftMs = plan.timelineDriftMs;
			if (plan.kind !== "late") applyDrift(plan.drift);
			return plan;
		},
		// Apply the correction in the SAMPLE domain rather than via
		// source.playbackRate: per-source rate skew puts a sub-sample
		// phase seam at every chunk boundary (audible as faint
		// crackle). The micro-resampler carries interpolation phase
		// and the previous packet's tail across packets, and its
		// output is always scheduled at rate 1, keeping chunk seams
		// sample-exact. Once correction ends it finishes on a whole sample
		// and hands back untouched audio, which keeps its treble.
		prepareSamples(samples, channels, playbackRate, firstFrameIndex) {
			const expectedFrame = nextFrameIndex;
			nextFrameIndex = firstFrameIndex + samples.length / channels;
			// What the resampler carries is from before the gap, and playing it after
			// the gap would click: drop it, along with the frames it held back.
			if (
				expectedFrame !== null &&
				Math.abs(firstFrameIndex - expectedFrame) >= RESAMPLER_GAP_FRAMES
			) {
				resampler = createMicroResamplerState();
			}
			if (playbackRate !== 1) resampler.engaged = true;
			if (!resampler.engaged) return samples;
			if (playbackRate === 1) {
				return finishResampling(resampler, samples, channels);
			}
			return resampleInterleaved(resampler, samples, channels, playbackRate);
		},
		observeContextClock(currentTime, nowMs) {
			contextClock.observe(currentTime, nowMs);
		},
		recordMiss() {
			readings.misses++;
		},
		restartTracking,
		reset() {
			restartTracking();
			readings.misses = 0;
		},
	};
}
