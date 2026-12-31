import type { ClockEstimate } from "../../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import {
	type AudioOutputGraph,
	type AudioOutputGraphOptions,
	type AudioOutputMode,
	createAudioOutputGraph,
} from "./audio-output-graph";
import { bindMediaSession } from "./media-session";
import { createPcmCollector } from "./pcm-collector";
import { type PcmFormat, readInterleavedPcm } from "./pcm-playback";
import {
	createRecoveryTracker,
	DEFAULT_TARGET_DELAY_SECONDS,
	getQueuedBufferSeconds,
	type RecoveryEvent,
} from "./playback-buffer";
import {
	type AudioQualityMetrics,
	createPlaybackHealth,
	hasVisibleQualityChange,
	INITIAL_QUALITY_METRICS,
	LINK_STALL_WARNING_MS,
} from "./playback-health";
import type { PlaybackSyncState } from "./playback-sync-state";
import {
	createSourceScheduler,
	type SourceScheduler,
} from "./source-scheduler";
import {
	type AudioSyncMetrics,
	createInitialSyncMetrics,
	createSyncReporter,
} from "./sync-reporter";
import {
	createChunkAccumulator,
	type TimelineChunk,
} from "./timeline-chunk-accumulator";
import { createTimelineSync } from "./timeline-sync";

const TARGET_DELAY_SECONDS = DEFAULT_TARGET_DELAY_SECONDS;
// Audio waiting for a full chunk plays once packets stop for this long. Waiting for
// the next packet could be too late: it may not come until the host's app next plays.
const PENDING_AUDIO_FLUSH_MS = 200;
const TIMELINE_FLUSH_THRESHOLD_FRAMES = 4800; // 100ms at 48kHz
const UNTIMED_FLUSH_THRESHOLD_FRAMES = 480; // ~10ms at 48kHz - small enough for low latency
const UNTIMED_LEAD_SECONDS = 0.02;
const OUTPUT_STOPPED_GRACE_MS = 2000;
const UNDERRUN_TOLERANCE_SECONDS = 0.05;
const QUALITY_REPORT_INTERVAL_PACKETS = 20;
const PACKET_LOG_INTERVAL = 50;
const OUTPUT_VOLUME = 0.8;
// Packets from a host on a large audio buffer can reach a listener on one at the
// same point of its render period every time, so readings of the context's clock
// taken as they arrive all lag alike. Readings on a timer of their own spread
// over the whole period.
const CONTEXT_CLOCK_SAMPLE_MS = 10;

interface PlaybackSnapshot {
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
}

export interface PlaybackEngineOptions {
	format: PcmFormat;
	outputMode: AudioOutputMode;
	clockEstimate?: ClockEstimate | null;
	createOutput?: (options: AudioOutputGraphOptions) => AudioOutputGraph;
	/** What the media Play key should do, when it takes more than playing. */
	onMediaPlay?: () => void;
}

interface PlaybackResetOptions {
	fadeOut: boolean;
	keepRecoveryHistory: boolean;
}

export interface PlaybackEngine {
	snapshot(): PlaybackSnapshot;
	subscribe(listener: () => void): () => void;
	ensureOutput(): void;
	play(): void;
	pause(): void;
	togglePlay(): void;
	push(data: ArrayBuffer, timeline?: TimelineAudioMetadata): void;
	reset(): void;
	resync(): void;
	setClock(estimate: ClockEstimate | null): void;
	setFormat(format: PcmFormat): void;
	setOutputMode(mode: AudioOutputMode): void;
	getAnalyser(): AnalyserNode | null;
	release(): void;
}

interface ActiveOutput {
	graph: AudioOutputGraph;
	scheduler: SourceScheduler;
	unbindMediaSession: () => void;
}

type ChunkOutcome = "scheduled" | "dropped" | "reset";

function untimedFlushThresholdFrames(
	state: PlaybackSyncState,
	sampleRate: number,
): number {
	if (state === "playing") return UNTIMED_FLUSH_THRESHOLD_FRAMES;
	return TARGET_DELAY_SECONDS * sampleRate;
}

export function createPlaybackEngine({
	format: initialFormat,
	outputMode: initialOutputMode,
	clockEstimate: initialClockEstimate = null,
	createOutput = createAudioOutputGraph,
	onMediaPlay,
}: PlaybackEngineOptions): PlaybackEngine {
	let format = initialFormat;
	let outputMode = initialOutputMode;
	let clockEstimate = initialClockEstimate;
	let active: ActiveOutput | null = null;
	let isPlaying = false;
	let nextPlayTime = 0;
	let packetCount = 0;
	const health = createPlaybackHealth();
	let stallWarningTimer: ReturnType<typeof setTimeout> | undefined;
	const recovery = createRecoveryTracker();
	const timelineSync = createTimelineSync();
	let contextClockSampler: ReturnType<typeof setInterval> | undefined;
	const untimedSamples = createPcmCollector();
	const timelineChunks = createChunkAccumulator(
		TIMELINE_FLUSH_THRESHOLD_FRAMES,
	);
	let pendingAudioFlushTimer: ReturnType<typeof setTimeout> | undefined;
	const listeners = new Set<() => void>();
	let outputStoppedAtMs: number | null = null;
	let snapshot: PlaybackSnapshot = {
		isPlaying,
		quality: INITIAL_QUALITY_METRICS,
		sync: createInitialSyncMetrics(),
	};

	function publish(change: Partial<PlaybackSnapshot>) {
		snapshot = { ...snapshot, ...change };
		for (const listener of listeners) listener();
	}

	const sync = createSyncReporter({
		health,
		timeline: () => timelineSync.readings,
		isTimelineCalibrated: () => clockEstimate !== null,
		publish: (metrics) => publish({ sync: metrics }),
	});

	function publishQuality() {
		const quality = health.qualityMetrics();
		if (!hasVisibleQualityChange(snapshot.quality, quality)) return;
		publish({ quality });
	}

	function ensureOutput(): ActiveOutput {
		if (active) {
			active.graph.resume();
			return active;
		}
		const graph = createOutput({
			sampleRate: format.sampleRate,
			volume: OUTPUT_VOLUME,
			mode: outputMode,
		});
		active = {
			graph,
			scheduler: createSourceScheduler(graph.ctx, graph.gain),
			unbindMediaSession: bindMediaSession({
				play: onMediaPlay ?? play,
				pause,
			}),
		};
		return active;
	}

	function stopScheduledAudio(fadeOut: boolean) {
		if (!active) return;
		const { graph, scheduler } = active;
		if (fadeOut && scheduler.activeCount > 0) {
			scheduler.stopAllAt(graph.dipForResync());
			return;
		}
		scheduler.stopAll();
	}

	function dropPendingAudio() {
		clearTimeout(pendingAudioFlushTimer);
		untimedSamples.clear();
		timelineChunks.clear();
		nextPlayTime = 0;
	}

	function clearPlayback({
		fadeOut,
		keepRecoveryHistory,
	}: PlaybackResetOptions) {
		stopScheduledAudio(fadeOut);
		dropPendingAudio();
		if (keepRecoveryHistory) {
			timelineSync.restartTracking();
			return;
		}
		timelineSync.reset();
		recovery.clear();
	}

	function reset() {
		clearPlayback({ fadeOut: false, keepRecoveryHistory: false });
		health.forgetPacketTiming();
		sync.transition({ type: "reset" }, 0);
		health.forgetLateChunks();
	}

	function resync() {
		clearPlayback({ fadeOut: true, keepRecoveryHistory: false });
		health.reset();
		publishQuality();
		sync.transition({ type: "resync" }, 0);
	}

	function recoverAutomatically() {
		clearPlayback({ fadeOut: true, keepRecoveryHistory: true });
		recovery.markRecovered(performance.now());
		sync.transition({ type: "recover" }, 0);
	}

	function recordRecoverableFailure(type: RecoveryEvent["type"]) {
		if (!recovery.recordFailure(type, performance.now())) return false;
		recoverAutomatically();
		return true;
	}

	function startSamplingContextClock(ctx: AudioContext) {
		clearInterval(contextClockSampler);
		contextClockSampler = setInterval(() => {
			timelineSync.observeContextClock(ctx.currentTime, performance.now());
		}, CONTEXT_CLOCK_SAMPLE_MS);
	}

	function play() {
		if (isPlaying) return;
		const { graph } = ensureOutput();
		graph.resumePlayback();
		startSamplingContextClock(graph.ctx);
		isPlaying = true;
		nextPlayTime = 0;
		publish({ isPlaying });
		sync.transition({ type: "play" }, 0);
		console.log("[useAudioPlayer] Started playing");
	}

	function pause() {
		if (!isPlaying) return;
		isPlaying = false;
		publish({ isPlaying });
		active?.graph.pausePlayback();
		clearInterval(contextClockSampler);
		dropPendingAudio();
		// A pause isn't network jitter, and the old correction rate and resampler
		// state describe audio that will never be joined up with what comes next.
		health.forgetPacketTiming();
		timelineSync.restartTracking();
		sync.transition({ type: "pause" }, 0);
		console.log("[useAudioPlayer] Paused");
	}

	function logPacketProgress(frames: number, ctx: AudioContext) {
		packetCount++;
		if (packetCount % PACKET_LOG_INTERVAL !== 1) return;
		console.log(
			`[useAudioPlayer] Audio packet #${packetCount}, ${frames} frames, ctx.state=${ctx.state}`,
		);
	}

	function recordPacketHealth(frames: number) {
		health.recordPacket(frames / format.sampleRate, performance.now());
		if (health.packetsReceived % QUALITY_REPORT_INTERVAL_PACKETS === 0) {
			publishQuality();
		}
	}

	function handleUnderrun(currentTime: number) {
		const hasFallenBehind =
			nextPlayTime > 0 &&
			currentTime > nextPlayTime + UNDERRUN_TOLERANCE_SECONDS;
		if (!hasFallenBehind) return false;

		nextPlayTime = 0;
		health.recordUnderrun();
		sync.transition({ type: "recover" });
		return recordRecoverableFailure("underrun");
	}

	function queuedAudioSeconds(currentTime: number, pendingSampleCount: number) {
		return getQueuedBufferSeconds(
			currentTime,
			nextPlayTime,
			pendingSampleCount,
			format,
		);
	}

	function reportQueuedAudio(currentTime: number, pendingSampleCount: number) {
		const queuedSeconds = queuedAudioSeconds(currentTime, pendingSampleCount);
		sync.transition(
			{ type: "buffer", queuedSeconds, targetSeconds: TARGET_DELAY_SECONDS },
			queuedSeconds,
		);
	}

	function appendToQueue(
		{ graph, scheduler }: ActiveOutput,
		samples: Float32Array,
	) {
		const currentTime = graph.ctx.currentTime;
		const isQueueDrained = nextPlayTime < currentTime;
		const startTime = isQueueDrained
			? currentTime + UNTIMED_LEAD_SECONDS
			: nextPlayTime;
		nextPlayTime = scheduler.schedule(samples, format, startTime);
	}

	function pushUntimedAudio(output: ActiveOutput, samples: Float32Array) {
		const currentTime = output.graph.ctx.currentTime;
		const minFrames = untimedFlushThresholdFrames(
			sync.state,
			format.sampleRate,
		);
		untimedSamples.append(samples);
		reportQueuedAudio(currentTime, untimedSamples.sampleCount);
		if (untimedSamples.sampleCount / format.channels < minFrames) return;

		appendToQueue(output, untimedSamples.drain());
		reportQueuedAudio(currentTime, 0);
		health.acknowledgeUnderruns();
	}

	// Audio arriving clears the warning, but the host's app may have gone quiet.
	function scheduleEndOfStallWarning() {
		clearTimeout(stallWarningTimer);
		stallWarningTimer = setTimeout(() => {
			health.endLinkStallWarning();
			sync.update(sync.state, sync.queuedSeconds);
		}, LINK_STALL_WARNING_MS);
	}

	function dropLateChunk(): ChunkOutcome {
		timelineSync.recordMiss();
		health.recordUnderrun();
		health.recordLateChunk();
		scheduleEndOfStallWarning();
		sync.transition({ type: "recover" });
		return recordRecoverableFailure("timeline_miss") ? "reset" : "dropped";
	}

	function scheduleTimelineChunk(
		output: ActiveOutput,
		chunk: TimelineChunk,
		estimate: ClockEstimate,
	): ChunkOutcome {
		const nowMs = performance.now();
		const plan = timelineSync.planChunk(chunk, {
			currentTime: output.graph.ctx.currentTime,
			nowMs,
			estimate,
			targetDelaySeconds: TARGET_DELAY_SECONDS,
			nextPlayTime,
			isResyncAllowed: recovery.isResyncAllowed(nowMs),
		});
		if (plan.kind === "untimed") {
			appendToQueue(output, chunk.samples);
			return "scheduled";
		}
		if (plan.kind === "late") return dropLateChunk();
		if (plan.kind === "resync") {
			timelineSync.recordMiss();
			recoverAutomatically();
			return "reset";
		}

		const samples = timelineSync.prepareSamples(
			chunk.samples,
			format.channels,
			plan.drift.playbackRate,
			chunk.timeline.firstFrameIndex,
		);
		if (samples.length > 0) {
			const endTime = output.scheduler.schedule(
				samples,
				format,
				plan.startTime,
			);
			nextPlayTime = Math.max(nextPlayTime, endTime);
		}
		return "scheduled";
	}

	function scheduleTimelineChunks(
		output: ActiveOutput,
		chunks: TimelineChunk[],
		estimate: ClockEstimate,
	): ChunkOutcome {
		let outcome: ChunkOutcome = "dropped";
		for (const chunk of chunks) {
			const chunkOutcome = scheduleTimelineChunk(output, chunk, estimate);
			if (chunkOutcome === "reset") return chunkOutcome;
			if (chunkOutcome === "scheduled") outcome = chunkOutcome;
		}
		return outcome;
	}

	function flushPendingAudioOnceQuiet(output: ActiveOutput) {
		clearTimeout(pendingAudioFlushTimer);
		pendingAudioFlushTimer = setTimeout(() => {
			if (!clockEstimate) return;
			const chunks = timelineChunks.flush();
			const outcome = scheduleTimelineChunks(output, chunks, clockEstimate);
			if (outcome !== "scheduled") return;
			reportQueuedAudio(output.graph.ctx.currentTime, 0);
			health.acknowledgeUnderruns();
		}, PENDING_AUDIO_FLUSH_MS);
	}

	function pushTimelineAudio(
		output: ActiveOutput,
		samples: Float32Array,
		timeline: TimelineAudioMetadata,
		estimate: ClockEstimate,
	) {
		const frames = samples.length / format.channels;
		const readyChunks = timelineChunks.push(timeline, samples, frames);
		flushPendingAudioOnceQuiet(output);
		const pendingSampleCount = timelineChunks.pendingSampleCount(timeline);
		if (readyChunks.length === 0) {
			reportQueuedAudio(output.graph.ctx.currentTime, pendingSampleCount);
			return;
		}

		const outcome = scheduleTimelineChunks(output, readyChunks, estimate);
		if (outcome !== "scheduled") return;
		sync.transition(
			{ type: "scheduled" },
			queuedAudioSeconds(output.graph.ctx.currentTime, pendingSampleCount),
		);
		health.acknowledgeUnderruns();
	}

	// When the audio service restarts, the browser can leave the context suspended
	// for good, with no event, and packets still arriving would keep the page
	// reading "Playing". They are also the moment to notice.
	function hasOutputStopped(ctx: AudioContext): boolean {
		if (ctx.state !== "suspended") {
			outputStoppedAtMs = null;
			if (sync.state === "error") sync.transition({ type: "recover" }, 0);
			return false;
		}
		const nowMs = performance.now();
		outputStoppedAtMs ??= nowMs;
		if (nowMs - outputStoppedAtMs < OUTPUT_STOPPED_GRACE_MS) return false;
		sync.transition({ type: "error" }, 0);
		return true;
	}

	function push(data: ArrayBuffer, timeline?: TimelineAudioMetadata) {
		if (!isPlaying) return;
		if (!active) {
			console.warn("[useAudioPlayer] No audio context or gain node");
			return;
		}
		active.graph.resume();
		// Sources scheduled now would never play or finish, and would pile up.
		if (hasOutputStopped(active.graph.ctx)) return;

		const samples = readInterleavedPcm(data, format.channels);
		if (!samples) {
			console.warn("[useAudioPlayer] Invalid audio frame:", {
				length: data.byteLength,
			});
			return;
		}

		const frames = samples.length / format.channels;
		logPacketProgress(frames, active.graph.ctx);
		recordPacketHealth(frames);
		if (handleUnderrun(active.graph.ctx.currentTime)) return;

		if (timeline && clockEstimate) {
			pushTimelineAudio(active, samples, timeline, clockEstimate);
			return;
		}
		pushUntimedAudio(active, samples);
	}

	function release() {
		clearTimeout(stallWarningTimer);
		clearPlayback({ fadeOut: false, keepRecoveryHistory: false });
		active?.unbindMediaSession();
		clearInterval(contextClockSampler);
		active?.graph.dispose();
		active = null;
		if (!isPlaying) return;
		isPlaying = false;
		publish({ isPlaying });
	}

	return {
		snapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		ensureOutput() {
			ensureOutput();
		},
		play,
		pause,
		togglePlay() {
			if (isPlaying) {
				pause();
				return;
			}
			play();
		},
		push,
		reset,
		resync,
		setClock(estimate) {
			clockEstimate = estimate;
			// Losing the clock means losing the connection, and the host may come
			// back restarted: its frame indices and clock mean nothing to the old
			// anchors, which could place audio hours ahead.
			if (estimate === null) {
				timelineChunks.clear();
				timelineSync.restartTracking();
			}
			sync.update(sync.state);
		},
		setFormat(nextFormat) {
			format = nextFormat;
		},
		setOutputMode(mode) {
			outputMode = mode;
			active?.graph.setMode(mode);
		},
		getAnalyser: () => active?.graph.analyser ?? null,
		release,
	};
}
