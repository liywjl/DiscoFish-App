import OpusScript from "opusscript";
import { packOpusFrames } from "../../../shared/opus-frames";

export const OPUS_SAMPLE_RATE = 48000;
export const OPUS_CHANNELS = 2;
/** Samples per channel in one 20ms opus frame at 48kHz. */
export const OPUS_FRAME_SIZE = 960;
const OPUS_SHORT_FRAME_SIZE = 480;
const OPUS_BITRATE = 128000;

/**
 * Minimal surface of an opusscript encoder, injectable for tests.
 */
export interface OpusEncoderLike {
	encode(buffer: Buffer, frameSize: number): Buffer;
	setBitrate(bitrate: number): void;
	delete(): void;
}

function createDefaultEncoder(): OpusEncoderLike {
	const encoder = new OpusScript(
		OPUS_SAMPLE_RATE,
		OPUS_CHANNELS,
		OpusScript.Application.AUDIO,
	);
	encoder.setBitrate(OPUS_BITRATE);
	return encoder;
}

/**
 * Convert Float32 samples in [-1, 1] to Int16 with clamping. Non-finite
 * samples become silence, matching limitSampleForPlayback's behavior.
 */
export function floatToInt16(samples: Float32Array): Int16Array {
	const out = new Int16Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		const sample = samples[i];
		if (!Number.isFinite(sample)) continue;
		if (sample >= 1) {
			out[i] = 32767;
		} else if (sample <= -1) {
			out[i] = -32768;
		} else {
			out[i] = Math.round(sample * 32767);
		}
	}
	return out;
}

/**
 * Owns the lifecycle of a single opusscript encoder used to compress
 * outgoing timeline packets. The encoder is created lazily on first use; any
 * failure (init or encode) logs once, tears the encoder down, and leaves the
 * wrapper permanently in pcm-fallback mode so the stream never crashes.
 */
export class TimelineOpusEncoder {
	private encoder: OpusEncoderLike | null = null;
	private failed = false;
	private loggedError = false;
	private readonly createEncoder: () => OpusEncoderLike;

	constructor(createEncoder: () => OpusEncoderLike = createDefaultEncoder) {
		this.createEncoder = createEncoder;
	}

	/** True when the encoder exists (or can be created) and has not failed. */
	get ready(): boolean {
		return this.ensureEncoder();
	}

	private ensureEncoder(): boolean {
		if (this.failed) return false;
		if (this.encoder) return true;
		try {
			this.encoder = this.createEncoder();
			return true;
		} catch (err) {
			this.failed = true;
			this.logOnce("init", err);
			return false;
		}
	}

	/**
	 * Encode one interleaved stereo Float32 packet into a sequence of
	 * length-prefixed opus frames (u16 LE length + frame bytes). Returns null
	 * when the packet is not a whole number of 10ms frames or when the
	 * encoder is unavailable — callers fall back to pcm.
	 */
	encodePacket(float32: Float32Array): Buffer | null {
		const fitsStandardFrames =
			float32.length % (OPUS_FRAME_SIZE * OPUS_CHANNELS) === 0;
		const frameSize = fitsStandardFrames
			? OPUS_FRAME_SIZE
			: OPUS_SHORT_FRAME_SIZE;
		const samplesPerFrame = frameSize * OPUS_CHANNELS;
		if (float32.length === 0 || float32.length % samplesPerFrame !== 0) {
			return null;
		}
		if (!this.ensureEncoder() || !this.encoder) return null;

		try {
			const int16 = floatToInt16(float32);
			const frameCount = float32.length / samplesPerFrame;
			const frames: Uint8Array[] = [];
			for (let f = 0; f < frameCount; f++) {
				const frameBytes = Buffer.from(
					int16.buffer,
					f * samplesPerFrame * Int16Array.BYTES_PER_ELEMENT,
					samplesPerFrame * Int16Array.BYTES_PER_ELEMENT,
				);
				const encoded = this.encoder.encode(frameBytes, frameSize);
				frames.push(new Uint8Array(encoded));
			}
			const packed = packOpusFrames(frames);
			return Buffer.from(packed.buffer, packed.byteOffset, packed.byteLength);
		} catch (err) {
			this.failed = true;
			this.logOnce("encode", err);
			this.releaseEncoder();
			return null;
		}
	}

	destroy(): void {
		this.releaseEncoder();
	}

	private releaseEncoder(): void {
		if (!this.encoder) return;
		try {
			this.encoder.delete();
		} catch {
			// Encoder teardown failures are not actionable.
		}
		this.encoder = null;
	}

	private logOnce(stage: string, err: unknown): void {
		if (this.loggedError) return;
		this.loggedError = true;
		console.error(
			`[opus] Encoder ${stage} failed — falling back to PCM for all listeners:`,
			err,
		);
	}
}
