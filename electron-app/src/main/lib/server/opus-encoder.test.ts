import OpusScript from "opusscript";
import { describe, expect, it } from "vitest";
import { unpackOpusFrames } from "../../../shared/opus-frames";
import {
	floatToInt16,
	OPUS_CHANNELS,
	OPUS_FRAME_SIZE,
	OPUS_SAMPLE_RATE,
	type OpusEncoderLike,
	TimelineOpusEncoder,
} from "./opus-encoder";

const PACKET_FRAMES = 4800; // 100ms at 48kHz, as sent by the server

function makeStereoSine(
	frames = PACKET_FRAMES,
	frequencyHz = 440,
	amplitude = 0.5,
): Float32Array {
	const out = new Float32Array(frames * 2);
	for (let i = 0; i < frames; i++) {
		const sample =
			Math.sin((2 * Math.PI * frequencyHz * i) / OPUS_SAMPLE_RATE) * amplitude;
		out[i * 2] = sample;
		out[i * 2 + 1] = sample;
	}
	return out;
}

const COMPARE_LENGTH = 3500;

function leftChannel(stereo: ArrayLike<number>) {
	return Array.from(
		{ length: stereo.length / OPUS_CHANNELS },
		(_, frame) => stereo[frame * OPUS_CHANNELS],
	);
}

function decodeLeftChannel(frames: Uint8Array[]) {
	const decoder = new OpusScript(
		OPUS_SAMPLE_RATE,
		OPUS_CHANNELS,
		OpusScript.Application.AUDIO,
	);
	const decoded = frames.flatMap((frame) => {
		const pcm = decoder.decode(Buffer.from(frame));
		const int16 = new Int16Array(
			pcm.buffer,
			pcm.byteOffset,
			pcm.byteLength / Int16Array.BYTES_PER_ELEMENT,
		);
		return leftChannel(int16).map((sample) => sample / 32767);
	});
	decoder.delete();
	return decoded;
}

function correlationAt(reference: number[], decoded: number[], lag: number) {
	let dot = 0;
	let refEnergy = 0;
	let decEnergy = 0;
	reference.forEach((a, i) => {
		const b = decoded[i + lag];
		dot += a * b;
		refEnergy += a * a;
		decEnergy += b * b;
	});
	return dot / Math.sqrt(refEnergy * decEnergy + 1e-12);
}

function bestAlignment(reference: number[], decoded: number[]) {
	let best = { correlation: -1, lag: 0 };
	for (let lag = 0; lag < 960; lag++) {
		const correlation = correlationAt(reference, decoded, lag);
		if (correlation > best.correlation) best = { correlation, lag };
	}
	return best;
}

function relativeRmsError(reference: number[], decoded: number[], lag: number) {
	let errorEnergy = 0;
	let signalEnergy = 0;
	reference.forEach((sample, i) => {
		const diff = decoded[i + lag] - sample;
		errorEnergy += diff * diff;
		signalEnergy += sample * sample;
	});
	return Math.sqrt(errorEnergy / (signalEnergy + 1e-12));
}

describe("floatToInt16", () => {
	it("converts and clamps samples", () => {
		const out = floatToInt16(
			new Float32Array([0, 0.5, 1, 1.5, -1, -1.5, Number.NaN, Infinity]),
		);
		expect(Array.from(out)).toEqual([
			0,
			Math.round(0.5 * 32767),
			32767,
			32767,
			-32768,
			-32768,
			// Non-finite samples (NaN, Infinity) become silence, matching
			// limitSampleForPlayback — see floatToInt16's doc comment.
			0,
			0,
		]);
	});
});

describe("TimelineOpusEncoder", () => {
	it("round-trips a 100ms 440Hz stereo packet with high fidelity at <10% of PCM size", () => {
		const encoder = new TimelineOpusEncoder();
		const input = makeStereoSine();
		const packed = encoder.encodePacket(input);

		expect(packed).not.toBeNull();
		if (!packed) return;

		// ~24x bandwidth reduction: encoded packet must be under 10% of the
		// 38400-byte Float32 PCM payload.
		const pcmBytes = input.length * Float32Array.BYTES_PER_ELEMENT;
		expect(packed.byteLength).toBeLessThan(pcmBytes * 0.1);

		// 5 x 20ms frames per 100ms packet.
		const frames = unpackOpusFrames(packed);
		expect(frames).toHaveLength(5);

		// Decode with opusscript's own decoder and compare against the input.
		const decodedLeft = decodeLeftChannel(frames);
		encoder.destroy();

		expect(decodedLeft).toHaveLength(PACKET_FRAMES);

		// Opus introduces a constant algorithmic delay, so search for the best
		// alignment before measuring correlation and RMS error.
		const reference = leftChannel(input).slice(0, COMPARE_LENGTH);
		const alignment = bestAlignment(reference, decodedLeft);
		expect(alignment.correlation).toBeGreaterThan(0.95);
		expect(
			relativeRmsError(reference, decodedLeft, alignment.lag),
		).toBeLessThan(0.35);
	});

	it("rejects packets that are not a whole number of 10ms frames", () => {
		const encoder = new TimelineOpusEncoder();
		expect(encoder.encodePacket(new Float32Array(0))).toBeNull();
		expect(
			encoder.encodePacket(
				new Float32Array(OPUS_FRAME_SIZE * OPUS_CHANNELS - 2),
			),
		).toBeNull();
		// A single whole 20ms frame is fine.
		expect(
			encoder.encodePacket(makeStereoSine(OPUS_FRAME_SIZE)),
		).not.toBeNull();
		encoder.destroy();
	});

	it.each([
		480, 1440,
	])("encodes %i stereo frames without PCM fallback", (frames) => {
		const encoder = new TimelineOpusEncoder();
		const decoder = new OpusScript(
			OPUS_SAMPLE_RATE,
			OPUS_CHANNELS,
			OpusScript.Application.AUDIO,
		);
		try {
			const input = makeStereoSine(frames);
			const packed = encoder.encodePacket(input);
			expect(packed).not.toBeNull();
			if (!packed) return;
			const decoded = unpackOpusFrames(packed).map((frame) =>
				decoder.decode(Buffer.from(frame)),
			);
			expect(
				decoded.reduce((bytes, frame) => bytes + frame.byteLength, 0),
			).toBe(frames * OPUS_CHANNELS * 2);
			expect(packed.byteLength).toBeLessThan(input.byteLength * 0.15);
		} finally {
			encoder.destroy();
			decoder.delete();
		}
	});

	it("reports not ready and returns null when encoder creation fails", () => {
		const encoder = new TimelineOpusEncoder(() => {
			throw new Error("no wasm");
		});
		expect(encoder.ready).toBe(false);
		expect(encoder.encodePacket(makeStereoSine())).toBeNull();
	});

	it("falls back permanently after an encode failure without throwing", () => {
		let deleted = 0;
		const failing: OpusEncoderLike = {
			encode: () => {
				throw new Error("encode exploded");
			},
			setBitrate: () => {},
			delete: () => {
				deleted++;
			},
		};
		const encoder = new TimelineOpusEncoder(() => failing);

		expect(encoder.ready).toBe(true);
		expect(encoder.encodePacket(makeStereoSine())).toBeNull();
		expect(encoder.ready).toBe(false);
		expect(encoder.encodePacket(makeStereoSine())).toBeNull();
		expect(deleted).toBe(1);
	});
});
