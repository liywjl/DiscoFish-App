export const DEFAULT_TARGET_DELAY_SECONDS = 1.5;
const MIN_TARGET_DELAY_SECONDS = 1;
const MAX_TARGET_DELAY_SECONDS = 2;
const MIN_HEALTHY_BUFFER_SECONDS = 0.25;
const JITTER_WARNING_MS = 80;
const AUTO_RECOVERY_WINDOW_MS = 8000;
const AUTO_RECOVERY_FAILURE_THRESHOLD = 3;
const AUTO_RECOVERY_COOLDOWN_MS = 3000;
const MAX_CONTIGUOUS_GAP_SECONDS = 0.25;

export interface BufferConfig {
	sampleRate: number;
	channels: number;
}

export interface SyncHealthInput {
	queuedSeconds: number;
	bufferUnderruns: number;
	recentUnderruns: number;
	averageJitterMs: number;
	maxJitterMs: number;
	targetDelaySeconds?: number;
}

export type AudioQualityStatus = "good" | "acceptable" | "warning" | "critical";

type RecoveryEventType = "underrun" | "timeline_miss" | "drift";

export interface RecoveryEvent {
	type: RecoveryEventType;
	atMs: number;
}

export interface RecoveryDecisionInput {
	events: RecoveryEvent[];
	nowMs: number;
	lastRecoveryAtMs?: number;
	windowMs?: number;
	threshold?: number;
	cooldownMs?: number;
}

export function clampTargetDelay(seconds: number): number {
	if (!Number.isFinite(seconds)) return DEFAULT_TARGET_DELAY_SECONDS;
	return Math.min(
		MAX_TARGET_DELAY_SECONDS,
		Math.max(MIN_TARGET_DELAY_SECONDS, seconds),
	);
}

export function getPacketFrameCount(
	sampleCount: number,
	channels: number,
): number {
	if (
		!Number.isFinite(sampleCount) ||
		!Number.isFinite(channels) ||
		channels <= 0
	) {
		return 0;
	}
	return Math.floor(sampleCount / channels);
}

export function getPacketDurationSeconds(
	sampleCount: number,
	config: BufferConfig,
): number {
	const frames = getPacketFrameCount(sampleCount, config.channels);
	if (!Number.isFinite(config.sampleRate) || config.sampleRate <= 0) return 0;
	return frames / config.sampleRate;
}

export function getQueuedBufferSeconds(
	currentTime: number,
	nextPlayTime: number,
	pendingSampleCount: number,
	config: BufferConfig,
): number {
	const scheduledSeconds = Math.max(0, nextPlayTime - currentTime);
	return (
		scheduledSeconds + getPacketDurationSeconds(pendingSampleCount, config)
	);
}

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

export function isSyncDegraded(input: SyncHealthInput): boolean {
	const targetDelaySeconds = clampTargetDelay(
		input.targetDelaySeconds ?? DEFAULT_TARGET_DELAY_SECONDS,
	);
	const lowBufferThreshold = Math.min(
		MIN_HEALTHY_BUFFER_SECONDS,
		targetDelaySeconds / 4,
	);

	return (
		input.recentUnderruns > 0 ||
		input.queuedSeconds < lowBufferThreshold ||
		input.averageJitterMs > JITTER_WARNING_MS ||
		input.maxJitterMs > JITTER_WARNING_MS * 2
	);
}

export function classifyAudioQuality(
	averageLatencyMs: number,
	maxLatencyMs: number,
): AudioQualityStatus {
	if (averageLatencyMs > 150 || maxLatencyMs > 300) return "critical";
	if (averageLatencyMs > 80 || maxLatencyMs > 200) return "warning";
	if (averageLatencyMs > 40) return "acceptable";
	return "good";
}

export function pruneRecoveryEvents(
	events: RecoveryEvent[],
	nowMs: number,
	windowMs = AUTO_RECOVERY_WINDOW_MS,
): RecoveryEvent[] {
	return events.filter((event) => nowMs - event.atMs <= windowMs);
}

export function shouldAutoRecover(input: RecoveryDecisionInput): boolean {
	const windowMs = input.windowMs ?? AUTO_RECOVERY_WINDOW_MS;
	const threshold = input.threshold ?? AUTO_RECOVERY_FAILURE_THRESHOLD;
	const cooldownMs = input.cooldownMs ?? AUTO_RECOVERY_COOLDOWN_MS;
	const recentEvents = pruneRecoveryEvents(input.events, input.nowMs, windowMs);
	const lastRecoveryAtMs = input.lastRecoveryAtMs ?? -Infinity;

	return (
		recentEvents.length >= threshold &&
		input.nowMs - lastRecoveryAtMs >= cooldownMs
	);
}

export interface RecoveryTracker {
	recordFailure(type: RecoveryEventType, nowMs: number): boolean;
	markRecovered(nowMs: number): void;
	isResyncAllowed(nowMs: number): boolean;
	clear(): void;
}

export function createRecoveryTracker(): RecoveryTracker {
	let events: RecoveryEvent[] = [];
	let lastRecoveryAtMs = -Infinity;

	return {
		recordFailure(type, nowMs) {
			events = pruneRecoveryEvents([...events, { type, atMs: nowMs }], nowMs);
			const isRecoveryDue = shouldAutoRecover({
				events,
				nowMs,
				lastRecoveryAtMs,
			});
			if (isRecoveryDue) events = [];
			return isRecoveryDue;
		},
		markRecovered(nowMs) {
			lastRecoveryAtMs = nowMs;
		},
		isResyncAllowed(nowMs) {
			return nowMs - lastRecoveryAtMs >= AUTO_RECOVERY_COOLDOWN_MS;
		},
		clear() {
			events = [];
			lastRecoveryAtMs = -Infinity;
		},
	};
}
