import { describe, expect, it } from "vitest";
import { channelFrequencyBands } from "./channel-bands";

describe("channelFrequencyBands", () => {
	it("is silent for a channel without inputs", () => {
		expect(channelFrequencyBands([], { a: [9, 9, 9] }, { a: 50 })).toEqual([
			0, 0, 0, 0, 0, 0,
		]);
	});

	it("takes the loudest value of each band across inputs", () => {
		const bands = channelFrequencyBands(
			[{ streamId: "a" }, { streamId: "b" }],
			{ a: [10, 0, 30, 5, 0, 1], b: [5, 20, 10, 0, 0, 2] },
			{ a: 99, b: 99 },
		);
		expect(bands).toEqual([10, 20, 30, 5, 0, 2]);
	});

	it("keeps six bands and pads short frequency data", () => {
		expect(
			channelFrequencyBands(
				[{ streamId: "a" }],
				{ a: [1, 2, 3, 4, 5, 6, 7, 8] },
				{},
			),
		).toEqual([1, 2, 3, 4, 5, 6]);
		expect(
			channelFrequencyBands([{ streamId: "a" }], { a: [4, 3] }, {}),
		).toEqual([4, 3, 0, 0, 0, 0]);
	});

	it("ignores inputs whose frequency data is silent", () => {
		const bands = channelFrequencyBands(
			[{ streamId: "a" }, { streamId: "b" }],
			{ a: [0, 0, 0, 0, 0, 0], b: [0, 8, 0, 0, 0, 0] },
			{},
		);
		expect(bands).toEqual([0, 8, 0, 0, 0, 0]);
	});

	it("falls back to the loudest input level when no frequency data is live", () => {
		const bands = channelFrequencyBands(
			[{ streamId: "a" }, { streamId: "b" }, { streamId: "missing" }],
			{ a: [0, 0, 0] },
			{ a: 40, b: 100 },
		);
		expect(bands).toEqual([100, 90, 75, 60, 45, 30]);
	});

	it("is silent when inputs have neither frequency data nor levels", () => {
		expect(channelFrequencyBands([{ streamId: "a" }], {}, {})).toEqual([
			0, 0, 0, 0, 0, 0,
		]);
	});
});
