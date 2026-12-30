import { describe, expect, it } from "vitest";
import {
	createMicroResamplerState,
	finishResampling,
	resampleInterleaved,
} from "./micro-resampler";

const CHANNELS = 2;
const SAMPLE_RATE = 48000;
const PACKET_FRAMES = 4800; // 100ms

function sinePacket(
	startFrame: number,
	frames: number,
	freq = 440,
): Float32Array {
	const out = new Float32Array(frames * CHANNELS);
	for (let i = 0; i < frames; i++) {
		const t = (startFrame + i) / SAMPLE_RATE;
		const v = Math.sin(2 * Math.PI * freq * t);
		out[i * CHANNELS] = v;
		out[i * CHANNELS + 1] = -v;
	}
	return out;
}

function levelSwingDb(freq: number, ratio: number): number {
	const state = createMicroResamplerState();
	const left: number[] = [];
	for (let p = 0; p < 20; p++) {
		const packet = sinePacket(p * PACKET_FRAMES, PACKET_FRAMES, freq);
		const out = resampleInterleaved(state, packet, CHANNELS, ratio);
		for (let i = 0; i < out.length; i += CHANNELS) left.push(out[i]);
	}
	const outputFreq = freq * ratio;
	const windowFrames = 64;
	const levels: number[] = [];
	for (let at = 4800; at + windowFrames <= left.length; at += windowFrames) {
		let sine = 0;
		let cosine = 0;
		for (let i = at; i < at + windowFrames; i++) {
			const angle = (2 * Math.PI * outputFreq * i) / SAMPLE_RATE;
			sine += left[i] * Math.sin(angle);
			cosine += left[i] * Math.cos(angle);
		}
		levels.push((2 / windowFrames) * Math.hypot(sine, cosine));
	}
	return 20 * Math.log10(Math.max(...levels) / Math.min(...levels));
}

describe("micro-resampler treble", () => {
	it.each([
		[10000, 1],
		[15000, 3],
	])("keeps a %iHz tone within %i dB while correcting", (freq, limitDb) => {
		expect(levelSwingDb(freq, 1.005)).toBeLessThan(limitDb);
	});

	it("hands back untouched audio once correction ends", () => {
		const state = createMicroResamplerState();
		const freq = 440;
		const left: number[] = [];
		const keep = (out: Float32Array) => {
			for (let i = 0; i < out.length; i += CHANNELS) left.push(out[i]);
		};
		const packet = (p: number) =>
			sinePacket(p * PACKET_FRAMES, PACKET_FRAMES, freq);
		for (let p = 0; p < 5; p++) {
			keep(resampleInterleaved(state, packet(p), CHANNELS, 1.003));
		}
		keep(finishResampling(state, packet(5), CHANNELS));

		expect(state.engaged).toBe(false);
		const maxStep = (2 * Math.PI * freq * 1.01) / SAMPLE_RATE;
		for (let i = 1; i < left.length; i++) {
			expect(Math.abs(left[i] - left[i - 1])).toBeLessThanOrEqual(maxStep);
		}
		// The next packet follows on from the last frame of the finished one.
		const last = left[left.length - 1];
		expect(last).toBeCloseTo(packet(5)[(PACKET_FRAMES - 1) * CHANNELS], 6);
	});
});

describe("micro-resampler", () => {
	it("at ratio 1 reproduces the stream exactly (minus the frames held back)", () => {
		const state = createMicroResamplerState();
		const a = sinePacket(0, PACKET_FRAMES);
		const b = sinePacket(PACKET_FRAMES, PACKET_FRAMES);
		const outA = resampleInterleaved(state, a, CHANNELS, 1);
		const outB = resampleInterleaved(state, b, CHANNELS, 1);

		// First call holds back two frames for interpolating; second returns them.
		expect(outA.length).toBe((PACKET_FRAMES - 2) * CHANNELS);
		expect(outB.length).toBe(PACKET_FRAMES * CHANNELS);

		const combined = new Float32Array(outA.length + outB.length);
		combined.set(outA, 0);
		combined.set(outB, outA.length);
		const reference = new Float32Array(a.length + b.length);
		reference.set(a, 0);
		reference.set(b, a.length);
		for (let i = 0; i < combined.length; i++) {
			expect(combined[i]).toBeCloseTo(reference[i], 6);
		}
	});

	it("produces no discontinuities at packet boundaries while correcting", () => {
		// A pure sine resampled at +0.4% must stay smooth across 20 packet
		// seams: the max sample-to-sample step of a 440Hz sine at 48kHz is
		// 2*pi*440/48000 ≈ 0.0576. Any seam glitch would exceed it.
		const state = createMicroResamplerState();
		const ratio = 1.004;
		const chunks: Float32Array[] = [];
		for (let p = 0; p < 20; p++) {
			chunks.push(
				resampleInterleaved(
					state,
					sinePacket(p * PACKET_FRAMES, PACKET_FRAMES),
					CHANNELS,
					ratio,
				),
			);
		}
		const maxStep = (2 * Math.PI * 440 * ratio) / SAMPLE_RATE + 1e-3;
		let prevLeft: number | null = null;
		for (const chunk of chunks) {
			for (let i = 0; i < chunk.length / CHANNELS; i++) {
				const left = chunk[i * CHANNELS];
				if (prevLeft !== null) {
					expect(Math.abs(left - prevLeft)).toBeLessThanOrEqual(maxStep);
				}
				prevLeft = left;
			}
		}
	});

	it("time-compresses by the requested ratio over many packets", () => {
		const state = createMicroResamplerState();
		const ratio = 0.998; // playing slower: more output than input
		let totalOut = 0;
		const packets = 50;
		for (let p = 0; p < packets; p++) {
			const out = resampleInterleaved(
				state,
				sinePacket(p * PACKET_FRAMES, PACKET_FRAMES),
				CHANNELS,
				ratio,
			);
			totalOut += out.length / CHANNELS;
		}
		const totalIn = packets * PACKET_FRAMES;
		expect(totalOut).toBeGreaterThan(totalIn / ratio - 4);
		expect(totalOut).toBeLessThan(totalIn / ratio + 4);
	});

	it("keeps phase bounded in [0, ratio)", () => {
		const state = createMicroResamplerState();
		const ratio = 1.005;
		for (let p = 0; p < 100; p++) {
			resampleInterleaved(
				state,
				sinePacket(p * PACKET_FRAMES, 480),
				CHANNELS,
				ratio,
			);
			expect(state.phase).toBeGreaterThanOrEqual(0);
			expect(state.phase).toBeLessThan(ratio);
		}
	});

	it("preserves channel separation", () => {
		const state = createMicroResamplerState();
		const input = sinePacket(0, 1000);
		const out = resampleInterleaved(state, input, CHANNELS, 1.003);
		for (let i = 0; i < out.length / CHANNELS; i++) {
			// Right channel is the exact negation of the left in the fixture;
			// interpolation preserves that relationship sample-for-sample.
			expect(out[i * CHANNELS + 1]).toBeCloseTo(-out[i * CHANNELS], 6);
		}
	});

	it("passes degenerate inputs through unchanged", () => {
		const state = createMicroResamplerState();
		const empty = new Float32Array(0);
		expect(resampleInterleaved(state, empty, CHANNELS, 1.002)).toBe(empty);
		const odd = new Float32Array(3); // not a multiple of channels
		expect(resampleInterleaved(state, odd, CHANNELS, 1.002)).toBe(odd);
		const some = sinePacket(0, 10);
		expect(resampleInterleaved(state, some, CHANNELS, Number.NaN)).toBe(some);
	});
});
