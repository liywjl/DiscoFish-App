import { describe, expect, it } from "vitest";
import {
	analyzeSamples,
	limitSampleForPlayback,
	limitSamplesForPlayback,
	needsPlaybackLimiting,
} from "./audio-samples";

describe("audio sample safety", () => {
	it("leaves valid normalized Float32 audio untouched", () => {
		const samples = new Float32Array([-0.75, -0.1, 0, 0.1, 0.75]);
		const stats = analyzeSamples(samples);
		const limited = limitSamplesForPlayback(samples, stats);

		expect(limited).toBe(samples);
		expect(Array.from(limited)).toEqual(Array.from(samples));
		expect(needsPlaybackLimiting(stats)).toBe(false);
	});

	it("limits over-range samples before playback forwarding", () => {
		const samples = new Float32Array([-1.5, -1, 0, 1, 1.5]);
		const stats = analyzeSamples(samples);
		const limited = limitSamplesForPlayback(samples, stats);

		expect(limited).not.toBe(samples);
		expect(Array.from(limited)).toEqual([-1, -1, 0, 1, 1]);
		expect(needsPlaybackLimiting(stats)).toBe(true);
	});

	it("limits invalid samples found by the analysis pass", () => {
		const samples = new Float32Array([0.25, Number.NaN]);
		const limited = limitSamplesForPlayback(samples, analyzeSamples(samples));

		expect(Array.from(limited)).toEqual([0.25, 0]);
	});

	it("replaces invalid samples with silence", () => {
		expect(limitSampleForPlayback(Number.NaN)).toBe(0);
		expect(limitSampleForPlayback(Infinity)).toBe(0);
		expect(limitSampleForPlayback(-Infinity)).toBe(0);
	});

	it("reports peak, rms, clipping, and invalid sample counts", () => {
		const stats = analyzeSamples(new Float32Array([0.5, -1.25, 0, Number.NaN]));

		expect(stats.peak).toBe(1.25);
		expect(stats.clippedSamples).toBe(1);
		expect(stats.invalidSamples).toBe(1);
		expect(stats.rms).toBeCloseTo(Math.sqrt((0.25 + 1.5625) / 4));
	});
});
