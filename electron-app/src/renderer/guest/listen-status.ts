import type { ConnectionStatus } from "./connection/listener-connection";
import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "./playback/useAudioPlayer";

export type NoticeTone = "buffering" | "unstable" | "attention";

export interface PlaybackNoticeContent {
	tone: NoticeTone;
	message: string;
}

const CONNECTION_DOT_STYLES: Record<ConnectionStatus, string> = {
	connecting: "bg-amber-400",
	connected: "bg-emerald-400",
	playing: "bg-emerald-400",
};

const SYNC_DOT_STYLES: Record<AudioSyncMetrics["health"], string> = {
	idle: "bg-on-surface-variant/60",
	healthy: "bg-emerald-400",
	buffering: "bg-sky-400",
	degraded: "bg-amber-400",
	error: "bg-rose-400",
};

interface ListenState {
	status: ConnectionStatus;
	statusText: string;
	isPlaying: boolean;
	sync: AudioSyncMetrics;
}

function showsSyncStatus({ isPlaying, sync }: ListenState) {
	return isPlaying || sync.state === "paused";
}

function isFineTuning(sync: AudioSyncMetrics) {
	return sync.isCorrecting && sync.health === "healthy";
}

export function describeSyncStatus(state: ListenState) {
	const isConnectionLost = state.status === "connecting";
	if (isConnectionLost || !showsSyncStatus(state)) return state.statusText;
	const { sync } = state;
	return isFineTuning(sync) ? `${sync.label} · fine-tuning sync` : sync.label;
}

// Nothing will arrive until the host adds an input, so neither "Playing" nor
// "Syncing audio" is true, however long the listener waits.
export function isWaitingForInputs(
	{ status, isPlaying }: ListenState,
	channel?: { inputs: unknown[] },
) {
	return isPlaying && status !== "connecting" && channel?.inputs.length === 0;
}

export function describePlayback(
	state: ListenState,
	channel?: { inputs: unknown[] },
) {
	if (isWaitingForInputs(state, channel)) return "No inputs in this channel";
	return describeSyncStatus(state);
}

export function statusDotClass({ status, isPlaying, sync }: ListenState) {
	return isPlaying && status !== "connecting"
		? SYNC_DOT_STYLES[sync.health]
		: CONNECTION_DOT_STYLES[status];
}

function isConnectionDegraded(quality: AudioQualityMetrics) {
	return quality.quality === "warning" || quality.quality === "critical";
}

function needsAttention(sync: AudioSyncMetrics, quality: AudioQualityMetrics) {
	return (
		sync.health === "buffering" ||
		sync.health === "degraded" ||
		!sync.isTimelineCalibrated ||
		isConnectionDegraded(quality)
	);
}

function noticeTone(
	sync: AudioSyncMetrics,
	quality: AudioQualityMetrics,
): NoticeTone {
	if (sync.health === "buffering") return "buffering";
	if (quality.quality === "critical") return "unstable";
	return "attention";
}

function noticeMessage(
	sync: AudioSyncMetrics,
	quality: AudioQualityMetrics,
): string {
	if (sync.health === "buffering")
		return `${sync.message} ${sync.queuedSeconds.toFixed(1)}s ready`;
	if (!sync.isTimelineCalibrated) return "Calibrating shared playback timeline";
	if (quality.quality === "critical")
		return `Connection unstable - ${quality.averageLatencyMs}ms avg jitter`;
	return sync.message;
}

export function playbackNotice(
	sync: AudioSyncMetrics,
	quality: AudioQualityMetrics,
): PlaybackNoticeContent | null {
	if (!needsAttention(sync, quality)) return null;
	return {
		tone: noticeTone(sync, quality),
		message: noticeMessage(sync, quality),
	};
}
