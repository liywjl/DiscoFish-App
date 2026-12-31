import { isValidPcmFloat32ByteLength } from "../../../shared/audio-format";

export interface PcmFormat {
	channels: number;
	sampleRate: number;
}

export interface ScheduleInterleavedPcmOptions {
	ctx: BaseAudioContext;
	samples: Float32Array;
	format: PcmFormat;
	destination: AudioNode;
	sources: Set<AudioScheduledSourceNode>;
	startTime: number;
}

export function readInterleavedPcm(
	data: ArrayBuffer,
	channels: number,
): Float32Array | null {
	if (!isValidPcmFloat32ByteLength(data.byteLength, channels)) return null;
	return new Float32Array(data);
}

export function getQueuedSeconds(
	currentTime: number,
	nextPlayTime: number,
	pendingSampleCount: number,
	{ channels, sampleRate }: PcmFormat,
): number {
	const scheduledSeconds = Math.max(0, nextPlayTime - currentTime);
	const pendingFrames = Math.floor(pendingSampleCount / channels);
	return scheduledSeconds + pendingFrames / sampleRate;
}

export function interleavedToAudioBuffer(
	ctx: BaseAudioContext,
	samples: Float32Array,
	{ channels, sampleRate }: PcmFormat,
): AudioBuffer {
	const frames = samples.length / channels;
	const audioBuffer = ctx.createBuffer(channels, frames, sampleRate);
	for (let ch = 0; ch < channels; ch++) {
		const channelData = audioBuffer.getChannelData(ch);
		for (let i = 0; i < frames; i++) {
			channelData[i] = samples[i * channels + ch];
		}
	}
	return audioBuffer;
}

// Between two samples, Chromium reads the whole buffer through linear
// interpolation, losing treble and clicking at the end of every chunk. At another
// output rate it resamples anyway, and rounding would open gaps between chunks.
function onOutputSample(
	time: number,
	outputRate: number,
	bufferRate: number,
): number {
	if (outputRate !== bufferRate) return time;
	return Math.round(time * outputRate) / outputRate;
}

export function scheduleInterleavedPcm({
	ctx,
	samples,
	format,
	destination,
	sources,
	startTime,
}: ScheduleInterleavedPcmOptions): number {
	const audioBuffer = interleavedToAudioBuffer(ctx, samples, format);
	const source = ctx.createBufferSource();
	source.buffer = audioBuffer;
	source.connect(destination);
	sources.add(source);
	source.onended = () => sources.delete(source);
	const start = onOutputSample(startTime, ctx.sampleRate, format.sampleRate);
	source.start(start);
	return start + audioBuffer.duration;
}
