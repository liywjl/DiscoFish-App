import type { ClockEstimate } from "../../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";

// The player's target delay plus its late-chunk allowance: anything older can't
// be played. On a link slower than the stream the backlog sits in the host's and
// the network's queues, so only a new connection gets back to live audio.
const MAX_PLAYABLE_AUDIO_AGE_MS = 1750;
const LATE_AUDIO_LIMIT_MS = 5000;

export function createLateAudioWatch() {
	let lateSinceMs: number | null = null;

	return {
		reset() {
			lateSinceMs = null;
		},
		hasFallenBehind(
			metadata: TimelineAudioMetadata | undefined,
			clock: ClockEstimate | null,
			nowMs: number,
		): boolean {
			if (!metadata || !clock) return false;
			const ageMs = nowMs + clock.serverOffsetMs - metadata.serverTimeMs;
			if (ageMs <= MAX_PLAYABLE_AUDIO_AGE_MS) {
				lateSinceMs = null;
				return false;
			}
			lateSinceMs ??= nowMs;
			return nowMs - lateSinceMs >= LATE_AUDIO_LIMIT_MS;
		},
	};
}
