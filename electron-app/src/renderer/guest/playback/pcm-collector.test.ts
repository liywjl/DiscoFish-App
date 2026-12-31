import { describe, expect, it } from "vitest";
import { createPcmCollector } from "./pcm-collector";

describe("createPcmCollector", () => {
	it("joins appended parts in order when drained", () => {
		const collector = createPcmCollector();
		collector.append(new Float32Array([1, 2]));
		collector.append(new Float32Array([3]));
		collector.append(new Float32Array([4, 5]));

		expect(collector.sampleCount).toBe(5);
		expect(collector.drain()).toEqual(new Float32Array([1, 2, 3, 4, 5]));
		expect(collector.sampleCount).toBe(0);
	});

	it("hands back a single part without copying it", () => {
		const collector = createPcmCollector();
		const only = new Float32Array([1, 2]);
		collector.append(only);

		expect(collector.drain()).toBe(only);
	});

	it("discards collected parts on clear", () => {
		const collector = createPcmCollector();
		collector.append(new Float32Array([1, 2]));
		collector.clear();

		expect(collector.sampleCount).toBe(0);
		expect(collector.drain()).toEqual(new Float32Array(0));
	});
});
