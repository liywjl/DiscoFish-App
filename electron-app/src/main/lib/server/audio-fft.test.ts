import { describe, expect, it } from "vitest";
import { computeFrequencyBands, FFT_SIZE } from "./audio-fft";

const SAMPLE_RATE = 48000;

function tone(frequency: number, length = FFT_SIZE, amplitude = 1) {
	return Float32Array.from(
		{ length },
		(_, index) =>
			Math.sin((2 * Math.PI * frequency * index) / SAMPLE_RATE) * amplitude,
	);
}

function bandsOf(samples: Float32Array, writePos = FFT_SIZE) {
	return computeFrequencyBands(samples, writePos, SAMPLE_RATE);
}

function expectByteRange(bands: number[]) {
	for (const band of bands) {
		expect(band).toBeGreaterThanOrEqual(0);
		expect(band).toBeLessThanOrEqual(255);
	}
}

describe("computeFrequencyBands", () => {
	it("returns exactly 6 frequency bands", () => {
		expect(bandsOf(new Float32Array(FFT_SIZE))).toHaveLength(6);
	});

	it("returns values in valid range 0-255", () => {
		expectByteRange(bandsOf(tone(440, FFT_SIZE, 0.5)));
	});

	it("returns zeros for silence", () => {
		expect(bandsOf(new Float32Array(FFT_SIZE))).toEqual([0, 0, 0, 0, 0, 0]);
	});

	it("produces different bands for different frequencies", () => {
		const lowBands = bandsOf(tone(100));
		const highBands = bandsOf(tone(8000));
		expect(lowBands[0]).toBeGreaterThan(highBands[0]);
		expect(highBands[5]).toBeGreaterThanOrEqual(lowBands[5]);
	});

	it("handles full ring buffer wraparound", () => {
		const ringBuf = tone(440, FFT_SIZE * 2);
		const bands = bandsOf(ringBuf, ringBuf.length - 1);
		expect(bands).toHaveLength(6);
		expectByteRange(bands);
	});
});
