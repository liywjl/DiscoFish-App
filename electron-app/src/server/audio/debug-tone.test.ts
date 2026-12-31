import { describe, expect, it } from "vitest";
import { analyzeSamples } from "./audio-samples";
import { generateDebugTonePacket } from "./debug-tone";

const sampleRate = 48000;
const channels = 2;

function packet(
	options: Partial<Parameters<typeof generateDebugTonePacket>[0]> = {},
) {
	return generateDebugTonePacket({
		packetFrames: 4800,
		channels,
		sampleRate,
		frequencyHz: 440,
		gain: 0.12,
		emittedFrames: 0,
		totalFrames: sampleRate,
		fadeFrames: Math.round(0.035 * sampleRate),
		phase: 0,
		...options,
	});
}

describe("debug tone packet generation", () => {
	it("generates finite interleaved stereo samples within requested gain", () => {
		const { samples } = packet();
		const stats = analyzeSamples(samples);

		expect(samples).toHaveLength(4800 * channels);
		expect(stats.invalidSamples).toBe(0);
		expect(stats.clippedSamples).toBe(0);
		expect(stats.peak).toBeLessThanOrEqual(0.12);
		for (let frame = 0; frame < samples.length / channels; frame++) {
			expect(samples[frame * channels]).toBe(samples[frame * channels + 1]);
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
		expect(Math.abs(first[channels * 50])).toBeLessThan(0.12);
		expect(Math.abs(final[channels * 99])).toBeLessThan(0.12);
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
