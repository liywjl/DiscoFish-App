import { describe, expect, it } from "vitest";
import { CHANNELS, SAMPLE_RATE } from "./audio-config";
import { analyzeSamples } from "./audio-samples";
import { generateDebugTonePacket } from "./debug-tone";

function packet(
	options: Partial<Parameters<typeof generateDebugTonePacket>[0]> = {},
) {
	return generateDebugTonePacket({
		packetFrames: 4800,
		frequencyHz: 440,
		gain: 0.12,
		emittedFrames: 0,
		totalFrames: SAMPLE_RATE,
		fadeFrames: Math.round(0.035 * SAMPLE_RATE),
		phase: 0,
		...options,
	});
}

describe("debug tone packet generation", () => {
	it("generates finite interleaved stereo samples within requested gain", () => {
		const { samples } = packet();
		const stats = analyzeSamples(samples);

		expect(samples).toHaveLength(4800 * CHANNELS);
		expect(stats.invalidSamples).toBe(0);
		expect(stats.clippedSamples).toBe(0);
		expect(stats.peak).toBeLessThanOrEqual(0.12);
		for (let frame = 0; frame < samples.length / CHANNELS; frame++) {
			expect(samples[frame * CHANNELS]).toBe(samples[frame * CHANNELS + 1]);
		}
	});

	it("applies fade-in and fade-out envelopes", () => {
		const fadeFrames = 1680;
		const totalFrames = 9600;
		const first = packet({
			packetFrames: 100,
			emittedFrames: 0,
			totalFrames,
			fadeFrames,
		}).samples;
		const final = packet({
			packetFrames: 100,
			emittedFrames: totalFrames - 100,
			totalFrames,
			fadeFrames,
		}).samples;

		expect(first[0]).toBe(0);
		expect(Math.abs(first[CHANNELS * 50])).toBeLessThan(0.12);
		expect(Math.abs(final[CHANNELS * 99])).toBeLessThan(0.12);
	});

	it("carries phase across packets without restarting the sine wave", () => {
		const first = packet({ packetFrames: 480 });
		const second = packet({
			packetFrames: 480,
			emittedFrames: 480,
			phase: first.nextPhase,
		});
		const combined = packet({ packetFrames: 960 });

		expect(Array.from(first.samples)).toEqual(
			Array.from(combined.samples.slice(0, first.samples.length)),
		);
		expect(Array.from(second.samples)).toEqual(
			Array.from(combined.samples.slice(first.samples.length)),
		);
	});
});
