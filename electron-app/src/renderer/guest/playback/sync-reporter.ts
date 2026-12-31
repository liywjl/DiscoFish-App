import { listenerDiagnostics } from "../../support-report/diagnostics";
import type { JitterSnapshot, PlaybackHealth } from "./playback-health";
import {
	getPlaybackSyncSnapshot,
	type PlaybackSyncEvent,
	type PlaybackSyncSnapshot,
	type PlaybackSyncState,
	transitionPlaybackSyncState,
} from "./playback-sync-state";
import type { TimelineReadings } from "./timeline-sync";

export const SYNC_METRICS_PUBLISH_INTERVAL_MS = 250;

const MIN_HEALTHY_BUFFER_SECONDS = 0.25;
const JITTER_WARNING_MS = 80;

export interface AudioSyncMetrics {
	state: PlaybackSyncState;
	health: PlaybackSyncSnapshot["health"];
	label: string;
	message: string;
	canResync: boolean;
	queuedSeconds: number;
	averageJitterMs: number;
	maxJitterMs: number;
	connectionQuality: JitterSnapshot["connectionQuality"];
	underruns: number;
	recentUnderruns: number;
	isTimelineCalibrated: boolean;
	timelineDriftMs: number;
	timelineMisses: number;
	/** Playback rate applied for gradual drift correction (1 = no skew). */
	playbackRate: number;
	/** True while small drift is being corrected inaudibly via rate skew. */
	isCorrecting: boolean;
	/** Smoothed schedule error vs the shared timeline, in ms. */
	scheduleErrorMs: number;
}

const SYNC_STATUS_FIELDS = [
	"state",
	"health",
	"label",
	"message",
	"canResync",
	"isTimelineCalibrated",
	"isCorrecting",
] as const satisfies ReadonlyArray<keyof AudioSyncMetrics>;

export type SyncStatus = Pick<
	AudioSyncMetrics,
	(typeof SYNC_STATUS_FIELDS)[number]
>;

export interface SyncReporterSources {
	health: PlaybackHealth;
	timeline: () => Readonly<TimelineReadings>;
	isTimelineCalibrated: () => boolean;
	publish: (metrics: AudioSyncMetrics) => void;
	now?: () => number;
}

export interface SyncReporter {
	readonly state: PlaybackSyncState;
	readonly queuedSeconds: number;
	update(nextState: PlaybackSyncState, queuedSeconds?: number): void;
	transition(event: PlaybackSyncEvent, queuedSeconds?: number): void;
}

export function createInitialSyncMetrics(): AudioSyncMetrics {
	return {
		...getPlaybackSyncSnapshot("idle"),
		queuedSeconds: 0,
		averageJitterMs: 0,
		maxJitterMs: 0,
		connectionQuality: "good",
		underruns: 0,
		recentUnderruns: 0,
		isTimelineCalibrated: false,
		timelineDriftMs: 0,
		timelineMisses: 0,
		playbackRate: 1,
		isCorrecting: false,
		scheduleErrorMs: 0,
	};
}

function hasStatusChanged(previous: SyncStatus, next: SyncStatus) {
	return SYNC_STATUS_FIELDS.some((field) => previous[field] !== next[field]);
}

function hasAnyFieldChanged(
	previous: AudioSyncMetrics,
	next: AudioSyncMetrics,
) {
	const fields = Object.keys(next) as Array<keyof AudioSyncMetrics>;
	return fields.some((field) => previous[field] !== next[field]);
}

export function isSyncPublishDue(
	previous: SyncStatus,
	status: SyncStatus,
	msSinceLastPublish: number,
): boolean {
	return (
		hasStatusChanged(previous, status) ||
		msSinceLastPublish >= SYNC_METRICS_PUBLISH_INTERVAL_MS
	);
}

export function shouldPublishSyncMetrics(
	previous: AudioSyncMetrics,
	next: AudioSyncMetrics,
	msSinceLastPublish: number,
): boolean {
	if (hasStatusChanged(previous, next)) return true;
	if (!hasAnyFieldChanged(previous, next)) return false;
	return msSinceLastPublish >= SYNC_METRICS_PUBLISH_INTERVAL_MS;
}

function isRunningThin(
	queuedSeconds: number,
	jitter: JitterSnapshot,
	recentUnderruns: number,
) {
	return (
		recentUnderruns > 0 ||
		queuedSeconds < MIN_HEALTHY_BUFFER_SECONDS ||
		jitter.averageJitterMs > JITTER_WARNING_MS ||
		jitter.maxJitterMs > JITTER_WARNING_MS * 2
	);
}

function describeSync(
	status: SyncStatus,
	queuedSeconds: number,
	jitter: JitterSnapshot,
	{ underruns, recentUnderruns }: PlaybackHealth,
	timeline: Readonly<TimelineReadings>,
): AudioSyncMetrics {
	return {
		...status,
		queuedSeconds: Number(queuedSeconds.toFixed(2)),
		averageJitterMs: Math.round(jitter.averageJitterMs),
		maxJitterMs: Math.round(jitter.maxJitterMs),
		connectionQuality: jitter.connectionQuality,
		underruns,
		recentUnderruns,
		timelineDriftMs: Math.round(timeline.driftMs),
		timelineMisses: timeline.misses,
		playbackRate: Number(timeline.playbackRate.toFixed(4)),
		scheduleErrorMs: Math.round(timeline.scheduleErrorMs),
	};
}

export function createSyncReporter({
	health,
	timeline,
	isTimelineCalibrated,
	publish,
	now = () => performance.now(),
}: SyncReporterSources): SyncReporter {
	let state: PlaybackSyncState = "idle";
	let currentQueuedSeconds = 0;
	let published = createInitialSyncMetrics();
	let lastPublishAtMs = -Infinity;

	function recordAudioSample(queuedSeconds: number, jitterMs: number) {
		const readings = timeline();
		listenerDiagnostics.record(
			"audio.sample",
			{
				packets: health.packetsReceived,
				underruns: health.underruns,
				queuedSeconds,
				driftMs: readings.driftMs,
				jitterMs,
				timelineMisses: readings.misses,
			},
			1000,
		);
	}

	function enterState(nextState: PlaybackSyncState, isDegraded: boolean) {
		const snapshot = getPlaybackSyncSnapshot(nextState, isDegraded);
		if (state !== snapshot.state) {
			listenerDiagnostics.record(`playback.${snapshot.state}`);
		}
		state = snapshot.state;
		return snapshot;
	}

	function update(
		nextState: PlaybackSyncState,
		queuedSeconds = currentQueuedSeconds,
	) {
		const jitter = health.jitter();
		const isDegraded = isRunningThin(
			queuedSeconds,
			jitter,
			health.recentUnderruns,
		);
		const snapshot = enterState(nextState, isDegraded);
		currentQueuedSeconds = queuedSeconds;

		const readings = timeline();
		const status: SyncStatus = {
			...snapshot,
			isTimelineCalibrated: isTimelineCalibrated(),
			isCorrecting: readings.isCorrecting,
		};
		const nowMs = now();
		const msSinceLastPublish = nowMs - lastPublishAtMs;
		if (!isSyncPublishDue(published, status, msSinceLastPublish)) return;

		recordAudioSample(queuedSeconds, jitter.averageJitterMs);
		const next = describeSync(status, queuedSeconds, jitter, health, readings);
		if (!shouldPublishSyncMetrics(published, next, msSinceLastPublish)) return;
		published = next;
		lastPublishAtMs = nowMs;
		publish(next);
	}

	return {
		get state() {
			return state;
		},
		get queuedSeconds() {
			return currentQueuedSeconds;
		},
		update,
		transition(event, queuedSeconds = currentQueuedSeconds) {
			update(transitionPlaybackSyncState(state, event), queuedSeconds);
		},
	};
}
