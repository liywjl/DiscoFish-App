const JITTER_WINDOW_SIZE = 100;
const PACKET_INTERVAL_ALLOWANCE = 2;
// A stalled link delivers its backlog in a burst and looks healthy a moment later,
// so a warning would last milliseconds. One late chunk proves nothing: the first
// packet after the host's app resumes from a pause is late too.
const LATE_CHUNKS_TO_WARN = 2;
const LATE_CHUNK_BURST_MS = 1000;
export const LINK_STALL_WARNING_MS = 5000;

export type ConnectionQuality = "good" | "acceptable" | "warning" | "critical";

export interface JitterSnapshot {
	averageJitterMs: number;
	maxJitterMs: number;
	connectionQuality: ConnectionQuality;
}

export interface JitterWindow {
	push(sampleMs: number): void;
	snapshot(): JitterSnapshot;
	clear(): void;
}

export interface PlaybackHealth {
	readonly packetsReceived: number;
	readonly underruns: number;
	readonly recentUnderruns: number;
	recordPacket(packetSeconds: number, receivedAtMs: number): void;
	forgetPacketTiming(): void;
	recordUnderrun(): void;
	acknowledgeUnderruns(): void;
	recordLateChunk(): void;
	forgetLateChunks(): void;
	endLinkStallWarning(): void;
	jitter(): JitterSnapshot;
	reset(): void;
}

const QUIET_JITTER: JitterSnapshot = {
	averageJitterMs: 0,
	maxJitterMs: 0,
	connectionQuality: "good",
};

function classifyConnection(
	averageJitterMs: number,
	maxJitterMs: number,
): ConnectionQuality {
	if (averageJitterMs > 150 || maxJitterMs > 300) return "critical";
	if (averageJitterMs > 80 || maxJitterMs > 200) return "warning";
	if (averageJitterMs > 40) return "acceptable";
	return "good";
}

export function createJitterWindow(size = JITTER_WINDOW_SIZE): JitterWindow {
	const samples = new Float64Array(size);
	let count = 0;
	let nextIndex = 0;
	let sum = 0;

	function largestSample() {
		let largest = samples[0];
		for (let index = 1; index < count; index++) {
			largest = Math.max(largest, samples[index]);
		}
		return largest;
	}

	return {
		push(sampleMs) {
			if (!Number.isFinite(sampleMs)) return;
			if (count === size) sum -= samples[nextIndex];
			else count++;
			samples[nextIndex] = sampleMs;
			sum += sampleMs;
			nextIndex = (nextIndex + 1) % size;
		},
		snapshot() {
			if (count === 0) return QUIET_JITTER;
			const averageJitterMs = sum / count;
			const maxJitterMs = largestSample();
			return {
				averageJitterMs,
				maxJitterMs,
				connectionQuality: classifyConnection(averageJitterMs, maxJitterMs),
			};
		},
		clear() {
			count = 0;
			nextIndex = 0;
			sum = 0;
		},
	};
}

// Longer is a gap, not jitter: the host's app pausing, or a mix holding its other
// inputs for 200ms when one leaves. Neither says anything about the connection.
// A real stall shows up as an underrun or late chunks.
const MAX_JITTER_INTERVAL_MS = 190;

export function createPlaybackHealth(): PlaybackHealth {
	const jitterWindow = createJitterWindow();
	let packetsReceived = 0;
	let underruns = 0;
	let acknowledgedUnderruns = 0;
	let lastPacketAtMs: number | null = null;
	let lateChunksInARow = 0;
	let lastLateChunkAtMs = Number.NEGATIVE_INFINITY;
	let warnUntilMs = 0;

	return {
		get packetsReceived() {
			return packetsReceived;
		},
		get underruns() {
			return underruns;
		},
		get recentUnderruns() {
			return underruns - acknowledgedUnderruns;
		},
		recordPacket(packetSeconds, receivedAtMs) {
			packetsReceived++;
			if (lastPacketAtMs !== null) {
				const allowedIntervalMs =
					packetSeconds * 1000 * PACKET_INTERVAL_ALLOWANCE;
				const intervalMs = receivedAtMs - lastPacketAtMs;
				if (intervalMs <= MAX_JITTER_INTERVAL_MS) {
					jitterWindow.push(Math.max(0, intervalMs - allowedIntervalMs));
				}
			}
			lastPacketAtMs = receivedAtMs;
		},
		forgetPacketTiming() {
			lastPacketAtMs = null;
		},
		recordUnderrun() {
			underruns++;
		},
		acknowledgeUnderruns() {
			lateChunksInARow = 0;
			if (performance.now() < warnUntilMs) return;
			acknowledgedUnderruns = underruns;
		},
		recordLateChunk() {
			const nowMs = performance.now();
			const isSameBurst = nowMs - lastLateChunkAtMs <= LATE_CHUNK_BURST_MS;
			lateChunksInARow = isSameBurst ? lateChunksInARow + 1 : 1;
			lastLateChunkAtMs = nowMs;
			if (lateChunksInARow >= LATE_CHUNKS_TO_WARN) {
				warnUntilMs = nowMs + LINK_STALL_WARNING_MS;
			}
		},
		forgetLateChunks() {
			lateChunksInARow = 0;
		},
		endLinkStallWarning() {
			warnUntilMs = 0;
			acknowledgedUnderruns = underruns;
		},
		jitter: () => jitterWindow.snapshot(),
		reset() {
			jitterWindow.clear();
			lateChunksInARow = 0;
			warnUntilMs = 0;
			packetsReceived = 0;
			underruns = 0;
			acknowledgedUnderruns = 0;
			lastPacketAtMs = null;
		},
	};
}
