import { expect, it } from "vitest";
import { getMixHeadroomGain, mixSamples } from "./mix-samples";

it("keeps a single source at its own level", () => {
	expect(mixSamples([new Float32Array([0.5])])[0]).toBeCloseTo(0.5);
	expect(getMixHeadroomGain(1)).toBe(1);
});

it("turns two loud sources down before limiting them", () => {
	const mixed = mixSamples([new Float32Array([0.6]), new Float32Array([0.6])]);

	expect(mixed[0]).toBeCloseTo(1.2 / Math.sqrt(2));
});

it("limits a mix that is still too loud", () => {
	const mixed = mixSamples([new Float32Array([1]), new Float32Array([1])]);

	expect(mixed[0]).toBe(1);
});

it("leaves more headroom the more sources are playing", () => {
	expect(getMixHeadroomGain(2)).toBeGreaterThan(getMixHeadroomGain(4));
	expect(getMixHeadroomGain(4)).toBeCloseTo(0.5);
});
