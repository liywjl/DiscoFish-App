import type { Diagnostics } from "@discofish/protocol";
import { isValidPcmFloat32ByteLength } from "../../shared/audio-format";
import type { AudioLevels } from "../../shared/host-events";
import { channelsWithInput, streamIdsOf } from "../channels/channel-inputs";
import type { PerfMetrics } from "../monitoring/perf-metrics";
import { decodeRecorderFrame } from "../recorder/recorder-frame";
import type { ChannelState, StreamState } from "../server-state";
import { CHANNELS, SAMPLE_RATE } from "./audio-config";
import { AudioMeter } from "./audio-meter";
import {
	analyzeSamples,
	bufferFromSamples,
	float32View,
	limitSamplesForPlayback,
	type SampleStats,
} from "./audio-samples";
import type { MixSources } from "./mix/channel-mix";
import { ChannelMixer } from "./mix/channel-mixer";
import type { TimelineFanout } from "./timeline/timeline-fanout";

const RMS_TO_LEVEL = 510;
const MAX_LEVEL = 255;
const INVALID_AUDIO_DIAGNOSTIC_INTERVAL_MS = 1000;

type AudioRouterDeps = {
	streams: Map<string, StreamState>;
	channels: Map<string, ChannelState>;
	fanout: Pick<TimelineFanout, "send">;
	metrics: Pick<PerfMetrics, "audio">;
	diagnostics: Diagnostics;
	mix: MixSources;
};

export type AudioRouter = ReturnType<typeof createAudioRouter>;

function meterLevel(stats: SampleStats): number {
	return Math.min(MAX_LEVEL, Math.round(stats.rms * RMS_TO_LEVEL));
}

export function createAudioRouter({
	streams,
	channels,
	fanout,
	metrics,
	diagnostics,
	mix,
}: AudioRouterDeps) {
	const meters = new Map<string, AudioMeter>();
	// Only channels with more than one input need a mixer. A single input's audio
	// is forwarded as it came.
	const mixers = new Map<string, ChannelMixer>();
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

	function play(channel: ChannelState | undefined, payload: Buffer) {
		if (!channel || channel.clients.size === 0) return;
		fanout.send("channel", channel.id, payload, channel.clients);
	}

	function mixerFor(channelId: string): ChannelMixer {
		let mixer = mixers.get(channelId);
		if (!mixer) {
			mixer = new ChannelMixer({
				mixSources: mix,
				activeStreamIds: () => {
					const channel = channels.get(channelId);
					return channel ? streamIdsOf(channel) : [];
				},
				play: (samples) =>
					play(channels.get(channelId), bufferFromSamples(samples)),
			});
			mixers.set(channelId, mixer);
		}
		return mixer;
	}

	function dropMixer(channelId: string) {
		mixers.get(channelId)?.stop();
		mixers.delete(channelId);
	}

	// Inputs of a channel that were playing outside its mix, as alone before it
	// became one.
	function noteInputsPlayingElsewhere(
		channel: ChannelState,
		streamId: string,
		mixer: ChannelMixer,
		nowMs: number,
	) {
		for (const otherId of streamIdsOf(channel)) {
			const heardAtMs = lastHeardAt.get(otherId);
			if (otherId !== streamId && heardAtMs !== undefined)
				mixer.notePlayingElsewhere(otherId, heardAtMs, nowMs);
		}
	}

	function mixIntoChannel(
		channel: ChannelState,
		streamId: string,
		samples: Float32Array,
	) {
		const mixer = mixerFor(channel.id);
		const arrivedAtMs = performance.now();
		noteInputsPlayingElsewhere(channel, streamId, mixer, arrivedAtMs);
		mixer.add(streamId, samples, arrivedAtMs);
	}

	// A channel that stops being a mix, as when an input is removed, can still
	// hold audio of the input that remains, such as a host stall's backlog the
	// mix was waiting to play. It plays ahead of what follows it.
	function handOverFormerMix(channel: ChannelState, streamId: string) {
		const remaining = mixers.get(channel.id)?.takeRemaining(streamId) ?? [];
		dropMixer(channel.id);
		for (const chunk of remaining) play(channel, bufferFromSamples(chunk));
	}

	// Channel subscribers: single-input channels take the fast path
	// (forward raw payload). Multi-input channels go through the
	// mixer so listeners don't hear the sources time-slice.
	function routeToChannels(
		streamId: string,
		samples: Float32Array,
		payload: Buffer,
	) {
		for (const channel of channelsWithInput(channels, streamId)) {
			if (channel.inputs.length > 1) {
				mixIntoChannel(channel, streamId, samples);
				continue;
			}
			handOverFormerMix(channel, streamId);
			play(channel, payload);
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
		const frame = decodeRecorderFrame(data);
		if (!frame) return;
		if (!streams.has(frame.streamId)) return;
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

		routeToChannels(frame.streamId, playbackSamples, playbackPayload);
		lastHeardAt.set(frame.streamId, performance.now());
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
		for (const mixer of mixers.values()) total += mixer.queuedFloats;
		return total;
	}

	return {
		route,
		readLevels,
		forgetStream(streamId: string) {
			meters.delete(streamId);
			lastHeardAt.delete(streamId);
			for (const mixer of mixers.values()) mixer.forget(streamId);
		},
		pruneMixers() {
			for (const [channelId, mixer] of mixers) {
				const channel = channels.get(channelId);
				// A single input skips the mixer, so what it held back would otherwise
				// play out of date when the channel next becomes a mix.
				if (channel && channel.inputs.length > 1) {
					mixer.keepOnly(streamIdsOf(channel));
				} else {
					dropMixer(channelId);
				}
			}
		},
		reset() {
			meters.clear();
			lastHeardAt.clear();
			for (const channelId of [...mixers.keys()]) dropMixer(channelId);
		},
		resources() {
			return {
				channelMixers: mixers.size,
				mixerBufferedFloats: bufferedFloatCount(),
				audioLevelStreams: meters.size,
			};
		},
	};
}
