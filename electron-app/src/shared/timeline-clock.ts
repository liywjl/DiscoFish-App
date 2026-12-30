export interface ClockSyncSample {
	clientSentAtMs: number;
	clientReceivedAtMs: number;
	serverTimeMs: number;
}

export interface ClockEstimate {
	serverOffsetMs: number;
	rttMs: number;
	clientMidpointMs: number;
}

export function calculateClockEstimate(sample: ClockSyncSample): ClockEstimate {
	const rttMs = Math.max(0, sample.clientReceivedAtMs - sample.clientSentAtMs);
	const clientMidpointMs = sample.clientSentAtMs + rttMs / 2;
	return {
		serverOffsetMs: sample.serverTimeMs - clientMidpointMs,
		rttMs,
		clientMidpointMs,
	};
}

export function selectBestClockEstimate(
	samples: ClockSyncSample[],
	maxSamples = 8,
): ClockEstimate | null {
	const estimates = samples
		.slice(-maxSamples)
		.map(calculateClockEstimate)
		.filter(
			(sample) =>
				Number.isFinite(sample.serverOffsetMs) && Number.isFinite(sample.rttMs),
		)
		.sort((a, b) => a.rttMs - b.rttMs);

	if (estimates.length === 0) return null;

	const stable = estimates.slice(
		0,
		Math.max(1, Math.ceil(estimates.length / 2)),
	);
	const midpoint = Math.floor(stable.length / 2);
	const offsets = stable
		.map((sample) => sample.serverOffsetMs)
		.sort((a, b) => a - b);
	return {
		serverOffsetMs: offsets[midpoint],
		rttMs: stable[0].rttMs,
		clientMidpointMs: stable[midpoint].clientMidpointMs,
	};
}

export function estimateServerTimeMs(
	clientNowMs: number,
	estimate: ClockEstimate | null,
): number | null {
	if (!estimate) return null;
	return clientNowMs + estimate.serverOffsetMs;
}

function getTargetPlaybackDelayMs(targetDelaySeconds: number): number {
	return Math.max(0, targetDelaySeconds * 1000);
}

export interface TimelineTargetInput {
	audioContextCurrentTime: number;
	clientNowMs: number;
	chunkServerTimeMs: number;
	clockEstimate: ClockEstimate | null;
	targetDelaySeconds: number;
}

export interface TimelineAnchor {
	firstFrameIndex: number;
	serverTimeMs: number;
	sampleRate: number;
}

export function calculateChunkServerTimeMs(
	firstFrameIndex: number,
	anchor: TimelineAnchor,
): number {
	return (
		anchor.serverTimeMs +
		((firstFrameIndex - anchor.firstFrameIndex) / anchor.sampleRate) * 1000
	);
}

export function calculateTimelineTargetTime(
	input: TimelineTargetInput,
): number | null {
	const serverNowMs = estimateServerTimeMs(
		input.clientNowMs,
		input.clockEstimate,
	);
	if (serverNowMs === null) return null;

	const targetServerTimeMs =
		input.chunkServerTimeMs +
		getTargetPlaybackDelayMs(input.targetDelaySeconds);
	const secondsUntilTarget = (targetServerTimeMs - serverNowMs) / 1000;
	return input.audioContextCurrentTime + secondsUntilTarget;
}
