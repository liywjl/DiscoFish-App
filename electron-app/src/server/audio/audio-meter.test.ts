import { afterEach, expect, it, vi } from "vitest";
import * as fft from "./audio-fft";
import { AudioMeter } from "./audio-meter";

afterEach(() => vi.restoreAllMocks());

function tone(hz: number) {
	return Float32Array.from(
		{ length: fft.FFT_SIZE * 2 },
		(_, i) => 0.2 * Math.sin((2 * Math.PI * hz * Math.floor(i / 2)) / 48000),
	);
}

it("does no FFT during capture and analyzes only the latest samples on demand", () => {
	const analyze = vi.spyOn(fft, "computeFrequencyBands");
	const meter = new AudioMeter(48000, 2);
	meter.update(tone(100), 100, 0);
	meter.update(tone(8000), 100, 10);
	expect(analyze).not.toHaveBeenCalled();
	const reading = meter.read(10);
	expect(analyze).toHaveBeenCalledOnce();
	expect(reading.bands[5]).toBeGreaterThan(reading.bands[0]);
	meter.read(20);
	expect(analyze).toHaveBeenCalledOnce();
});

it("caps analysis at 20 Hz across multiple readers and picks up new audio", () => {
	const analyze = vi.spyOn(fft, "computeFrequencyBands");
	const meter = new AudioMeter(48000, 2);
	meter.update(tone(100), 100, 0);
	const initial = meter.read(0);
	meter.update(tone(8000), 100, 10);
	expect(meter.read(10).bands).toEqual(initial.bands);
	meter.read(49);
	expect(analyze).toHaveBeenCalledOnce();
	expect(meter.read(50).bands).not.toEqual(initial.bands);
	expect(analyze).toHaveBeenCalledTimes(2);
});

it("decays by elapsed time rather than the number of API reads", () => {
	const meter = new AudioMeter(48000, 2);
	meter.update(tone(100), 150, 0);
	meter.read(0);
	const faded = meter.read(150);
	expect(faded.level).toBe(75);
	expect(meter.read(150)).toEqual(faded);
	expect(meter.read(300)).toEqual({ level: 0, bands: [0, 0, 0, 0, 0, 0] });
});

it("skips stale audio analysis and waits for a full sample window", () => {
	const analyze = vi.spyOn(fft, "computeFrequencyBands");
	const meter = new AudioMeter(48000, 2);
	meter.update(new Float32Array(256), 100, 0);
	meter.read(0);
	expect(analyze).not.toHaveBeenCalled();
	meter.update(tone(100), 100, 10);
	meter.read(400);
	expect(analyze).not.toHaveBeenCalled();
});
