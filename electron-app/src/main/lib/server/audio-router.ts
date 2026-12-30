import type { Diagnostics } from "@discofish/protocol";
import { isValidPcmFloat32ByteLength } from "../../../shared/audio-format";
import type { AudioLevels } from "../../../shared/host-events";
import { CHANNELS, SAMPLE_RATE } from "./audio-config";
import { AudioMeter } from "./audio-meter";
import type { AudioProcessing } from "./audio-processing";
import {
	analyzeSamples,
	bufferFromSamples,
	float32View,
	limitSamplesForPlayback,
	type SampleStats,
} from "./audio-samples";
import type { ChannelMap, StreamChannelIndex } from "./channel-map";
import {
	type ChannelMixState,
	createChannelMixState,
	forgetStream,
	forgetStreamsOutside,
	hasArrivedSince,
	inputsQuietTogether,
	isWholeMixQuiet,
	notePlayingElsewhere,
	pushSamples,
	takeBufferedChunks,
	totalBufferedFloats,
	tryEmitMixed,
} from "./channelMixer";
import { decodeHelperFrame } from "./helper-frame";
import type { PerfMetrics } from "./perf-metrics";
import type { ChannelState, StreamState } from "./state-types";
import type { TimelineFanout } from "./timeline-fanout";

const RMS_TO_LEVEL = 510;
const MAX_LEVEL = 255;
const INVALID_AUDIO_DIAGNOSTIC_INTERVAL_MS = 1000;
// The capture helper hands audio to the server over a local socket, so a packet
// it sent just before the host stalled arrives on its own, a few milliseconds
// ahead of the audio that waited. Short enough that a player resuming at
// real-time pace delivers too little in the meantime to look like a backlog.
const WAITING_AUDIO_GRACE_MS = 15;

type WaitingAudio = {
	awaitedStreamIds: string[];
	sinceMs: number;
	grace: NodeJS.Timeout | null;
};

type AudioRouterDeps = {
	streams: Map<string, StreamState>;
	channelIndex: Pick<StreamChannelIndex, "channelsFor">;
	fanout: TimelineFanout;
	metrics: Pick<PerfMetrics, "audio">;
	diagnostics: Diagnostics;
	mix: AudioProcessing["mix"];
};

export type AudioRouter = ReturnType<typeof createAudioRouter>;

function meterLevel(stats: SampleStats): number {
	return Math.min(MAX_LEVEL, Math.round(stats.rms * RMS_TO_LEVEL));
}

export function createAudioRouter({
	streams,
	channelIndex,
	fanout,
	metrics,
	diagnostics,
	mix,
}: AudioRouterDeps) {
	const meters = new Map<string, AudioMeter>();
	// Per-channel mixer state, keyed by channelId. Only channels with more than
	// one input need an entry; single-input channels forward the raw payload
	// unchanged on the fast path.
	const mixStates = new Map<string, ChannelMixState>();
	const mixesReadingWaitingAudio = new Map<string, WaitingAudio>();
	const lastHeardAt = new Map<string, number>();

	function recordSampleStats(stats: SampleStats) {
		metrics.audio.inputSamplesClipped += stats.clippedSamples;
		metrics.audio.inputSamplesInvalid += stats.invalidSamples;
	}

	function updateMeter(streamId: string, samples: Float32Array, level: number) {
		let meter = meters.get(streamId);
		if (!meter) {
			meter = new AudioMeter(SAMPLE_RATE, CHANNELS);
			meters.set(streamId, meter);
		}
		meter.update(samples, level);
	}

	function mixStateFor(channelId: string): ChannelMixState {
		let state = mixStates.get(channelId);
		if (!state) {
			state = createChannelMixState();
			mixStates.set(channelId, state);
		}
		return state;
	}

	function emitMixed(channel: ChannelState, state: ChannelMixState) {
		const tryEmit = () =>
			tryEmitMixed(state, channel.streamIds, Date.now(), mix);
		for (let mixed = tryEmit(); mixed; mixed = tryEmit()) {
			if (channel.clients.size === 0) continue;
			fanout.send(
				"channel",
				channel.id,
				bufferFromSamples(mixed),
				channel.clients,
			);
		}
	}

	// A host that stalled reads each input's waiting audio in turn once it runs
	// again. Mixing as the first input's arrives would play it alone and leave
	// the others' audio behind, so mix once everything already waiting is in.
	function hasEveryAwaitedInput(state: ChannelMixState, waiting: WaitingAudio) {
		return waiting.awaitedStreamIds.every((awaited) =>
			hasArrivedSince(state, awaited, waiting.sinceMs),
		);
	}

	function emitWaitingAudio(
		channelId: string,
		streamId: string,
		state: ChannelMixState,
	) {
		const waiting = mixesReadingWaitingAudio.get(channelId);
		if (waiting?.grace) clearTimeout(waiting.grace);
		mixesReadingWaitingAudio.delete(channelId);
		if (mixStates.get(channelId) !== state) return;
		const channel = channelIndex
			.channelsFor(streamId)
			.find((candidate) => candidate.id === channelId);
		if (channel) emitMixed(channel, state);
	}

	function emitOnceWaitingAudioIsIn(
		channelId: string,
		streamId: string,
		state: ChannelMixState,
		waiting: WaitingAudio,
	) {
		setImmediate(() => {
			if (mixesReadingWaitingAudio.get(channelId) !== waiting) return;
			if (hasEveryAwaitedInput(state, waiting)) {
				emitWaitingAudio(channelId, streamId, state);
				return;
			}
			waiting.grace ??= setTimeout(
				() => emitWaitingAudio(channelId, streamId, state),
				WAITING_AUDIO_GRACE_MS,
			);
		});
	}

	// Inputs of a channel that were playing outside its mix, as alone before it
	// became one.
	function noteInputsPlayingElsewhere(
		channel: ChannelState,
		streamId: string,
		state: ChannelMixState,
		now: number,
	) {
		for (const otherId of channel.streamIds) {
			const heardAt = lastHeardAt.get(otherId);
			if (otherId !== streamId && heardAt !== undefined)
				notePlayingElsewhere(state, otherId, heardAt, now);
		}
	}

	function mixIntoChannel(
		channel: ChannelState,
		streamId: string,
		samples: Float32Array,
	) {
		const state = mixStateFor(channel.id);
		const arrivedAtMs = Date.now();
		noteInputsPlayingElsewhere(channel, streamId, state, arrivedAtMs);
		const isFirstAfterQuiet = isWholeMixQuiet(state);
		const awaitedStreamIds = isFirstAfterQuiet
			? inputsQuietTogether(state)
			: [];
		pushSamples(state, streamId, samples, arrivedAtMs);
		const waiting = mixesReadingWaitingAudio.get(channel.id);
		if (waiting) {
			if (waiting.grace && hasEveryAwaitedInput(state, waiting)) {
				clearTimeout(waiting.grace);
				waiting.grace = null;
				emitOnceWaitingAudioIsIn(channel.id, streamId, state, waiting);
			}
			return;
		}
		if (isFirstAfterQuiet) {
			const started = { awaitedStreamIds, sinceMs: arrivedAtMs, grace: null };
			mixesReadingWaitingAudio.set(channel.id, started);
			emitOnceWaitingAudioIsIn(channel.id, streamId, state, started);
			return;
		}
		emitMixed(channel, state);
	}

	// A channel that stops being a mix, as when an input is removed, can still
	// hold audio of the input that remains, such as a host stall's backlog the
	// mix was waiting to play. It plays ahead of what follows it.
	function handOverFormerMix(channel: ChannelState, streamId: string) {
		const state = mixStates.get(channel.id);
		if (!state) return;
		mixStates.delete(channel.id);
		const waiting = mixesReadingWaitingAudio.get(channel.id);
		if (waiting?.grace) clearTimeout(waiting.grace);
		mixesReadingWaitingAudio.delete(channel.id);
		for (const chunk of takeBufferedChunks(state, streamId)) {
			if (channel.clients.size === 0) continue;
			fanout.send(
				"channel",
				channel.id,
				bufferFromSamples(chunk),
				channel.clients,
			);
		}
	}

	// Channel subscribers: single-input channels take the fast path
	// (forward raw payload). Multi-input channels go through the
	// mixer so listeners don't hear the sources time-slice.
	function routeToChannels(
		streamId: string,
		samples: Float32Array,
		payload: Buffer,
	) {
		for (const channel of channelIndex.channelsFor(streamId)) {
			if (channel.streamIds.length > 1) {
				mixIntoChannel(channel, streamId, samples);
				continue;
			}
			handOverFormerMix(channel, streamId);
			if (channel.clients.size > 0)
				fanout.send("channel", channel.id, payload, channel.clients);
		}
	}

	function rejectInvalidAudio() {
		metrics.audio.encodeErrors++;
		diagnostics.record(
			"audio.invalid",
			{},
			INVALID_AUDIO_DIAGNOSTIC_INTERVAL_MS,
		);
	}

	function route(data: Buffer) {
		const frame = decodeHelperFrame(data);
		if (!frame) return;
		const stream = streams.get(frame.streamId);
		if (!stream) return;
		if (!isValidPcmFloat32ByteLength(frame.payload.byteLength, CHANNELS)) {
			rejectInvalidAudio();
			return;
		}

		const samples = float32View(frame.payload);
		const stats = analyzeSamples(samples);
		recordSampleStats(stats);
		const playbackSamples = limitSamplesForPlayback(samples, stats);
		const playbackPayload =
			playbackSamples === samples
				? frame.payload
				: bufferFromSamples(playbackSamples);
		updateMeter(frame.streamId, playbackSamples, meterLevel(stats));

		// Direct stream subscribers always receive the raw per-source
		// payload — they chose to listen to this stream specifically.
		if (stream.clients.size > 0)
			fanout.send("stream", frame.streamId, playbackPayload, stream.clients);
		routeToChannels(frame.streamId, playbackSamples, playbackPayload);
		lastHeardAt.set(frame.streamId, Date.now());
	}

	function readLevels(now: number): AudioLevels {
		const levels: AudioLevels = { streamLevels: {}, streamFrequencyBands: {} };
		for (const [streamId, meter] of meters) {
			const reading = meter.read(now);
			levels.streamLevels[streamId] = reading.level;
			levels.streamFrequencyBands[streamId] = reading.bands;
		}
		return levels;
	}

	function bufferedFloatCount() {
		let total = 0;
		for (const state of mixStates.values()) total += totalBufferedFloats(state);
		return total;
	}

	return {
		route,
		readLevels,
		forgetStream(streamId: string) {
			meters.delete(streamId);
			lastHeardAt.delete(streamId);
			for (const state of mixStates.values()) forgetStream(state, streamId);
		},
		// Drop mixer state for channels that no longer exist, and drop per-stream
		// buffers inside surviving channels for streams that were removed.
		pruneMixers(channels: ChannelMap) {
			for (const [channelId, state] of mixStates) {
				const channel = channels.get(channelId);
				// A single input skips the mixer, so what it held back would otherwise
				// play out of date when the channel next becomes a mix.
				if (channel && channel.streamIds.length > 1) {
					forgetStreamsOutside(state, channel.streamIds);
				} else {
					mixStates.delete(channelId);
				}
			}
		},
		reset() {
			meters.clear();
			lastHeardAt.clear();
			mixStates.clear();
		},
		resources() {
			return {
				channelMixers: mixStates.size,
				mixerBufferedFloats: bufferedFloatCount(),
				audioLevelStreams: meters.size,
			};
		},
	};
}
