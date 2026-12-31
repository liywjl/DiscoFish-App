import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import { createPcmCollector, type PcmCollector } from "./pcm-collector";

export interface TimelineChunk {
	key: string;
	timeline: TimelineAudioMetadata;
	samples: Float32Array;
}

export interface TimelineChunkAccumulator {
	push(
		timeline: TimelineAudioMetadata,
		samples: Float32Array,
		frames: number,
	): TimelineChunk[];
	flush(): TimelineChunk[];
	pendingSampleCount(timeline: TimelineAudioMetadata): number;
	clear(): void;
}

interface PendingChunk {
	timeline: TimelineAudioMetadata;
	frames: number;
	collector: PcmCollector;
}

function getTimelineKey(timeline: TimelineAudioMetadata): string {
	return `${timeline.timelineKind}:${timeline.timelineId}`;
}

function continuesChunk(
	pending: PendingChunk,
	timeline: TimelineAudioMetadata,
): boolean {
	return (
		pending.timeline.channels === timeline.channels &&
		pending.timeline.sampleRate === timeline.sampleRate &&
		pending.timeline.firstFrameIndex + pending.frames ===
			timeline.firstFrameIndex
	);
}

export function createChunkAccumulator(
	minFrames: number,
): TimelineChunkAccumulator {
	const pendingByTimeline = new Map<string, PendingChunk>();

	function takeChunk(key: string, pending: PendingChunk): TimelineChunk {
		pendingByTimeline.delete(key);
		return {
			key,
			timeline: { ...pending.timeline, frameCount: pending.frames },
			samples: pending.collector.drain(),
		};
	}

	function pendingChunkFor(
		key: string,
		timeline: TimelineAudioMetadata,
	): PendingChunk {
		const existing = pendingByTimeline.get(key);
		if (existing) return existing;
		const created = { timeline, frames: 0, collector: createPcmCollector() };
		pendingByTimeline.set(key, created);
		return created;
	}

	return {
		push(timeline, samples, frames) {
			const key = getTimelineKey(timeline);
			const ready: TimelineChunk[] = [];
			const interrupted = pendingByTimeline.get(key);
			if (interrupted && !continuesChunk(interrupted, timeline)) {
				ready.push(takeChunk(key, interrupted));
			}

			const pending = pendingChunkFor(key, timeline);
			pending.collector.append(samples);
			pending.frames += frames;
			if (pending.frames >= minFrames) ready.push(takeChunk(key, pending));
			return ready;
		},
		flush() {
			return [...pendingByTimeline].map(([key, pending]) =>
				takeChunk(key, pending),
			);
		},
		pendingSampleCount(timeline) {
			const pending = pendingByTimeline.get(getTimelineKey(timeline));
			return pending?.collector.sampleCount ?? 0;
		},
		clear() {
			pendingByTimeline.clear();
		},
	};
}
