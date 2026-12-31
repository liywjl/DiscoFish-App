import { describe, expect, it } from "vitest";
import { ChannelMix } from "./channel-mix";
import { MIX_CHUNK_FLOATS } from "./mix-input";
import { mixSamples } from "./mix-samples";

const FRAMES_PER_PACKET = MIX_CHUNK_FLOATS / 2;

function constantChunk(value: number) {
	return new Float32Array(MIX_CHUNK_FLOATS).fill(value);
}

describe("mixed packet timing", () => {
	it("waits for two 10 ms fragments without losing source order", () => {
		const mix = new ChannelMix(mixSamples);
		const fragment = (value: number) => new Float32Array(960).fill(value);
		for (const source of ["a", "b"]) mix.add(source, fragment(0.1), 1000);
		expect(mix.nextChunk(["a", "b"], 1000)).toBeNull();
		for (const source of ["a", "b"]) mix.add(source, fragment(0.2), 1010);
		const mixed = mix.nextChunk(["a", "b"], 1010);
		expect(mixed).toHaveLength(1920);
		expect(mixed?.[0]).toBeCloseTo(0.2 / Math.sqrt(2));
		expect(mixed?.[960]).toBeCloseTo(0.4 / Math.sqrt(2));
		expect(mix.nextChunk(["a", "b"], 1010)).toBeNull();
	});

	it("keeps at most 500 ms and resumes after a stalled source expires", () => {
		const mix = new ChannelMix(mixSamples);
		mix.add("stalled", new Float32Array(960), 1000);
		mix.add("live", new Float32Array(96_000).fill(0.25), 1200);
		expect(mix.queuedFloatsOf("live")).toBe(48_000);
		let packets = 0;
		while (mix.nextChunk(["live", "stalled"], 1200)) packets++;
		expect(packets).toBe(25);
		expect(mix.queuedFloatsOf("live")).toBe(0);
	});

	it("keeps sample order across the ring buffer boundary", () => {
		const mix = new ChannelMix(mixSamples);
		const ramp = (start: number, length: number) =>
			Float32Array.from({ length }, (_, index) => (start + index) / 100_000);
		mix.add("a", ramp(0, 1000), 1000);
		mix.add("a", ramp(1000, 47_800), 1000);
		const chunks: number[][] = [];
		for (let mixed = mix.nextChunk(["a"], 1000); mixed; ) {
			chunks.push([mixed[0], mixed[MIX_CHUNK_FLOATS - 1]]);
			mixed = mix.nextChunk(["a"], 1000);
		}
		expect(chunks).toHaveLength(25);
		expect(chunks[0][0]).toBeCloseTo(800 / 100_000);
		expect(chunks[24][0]).toBeCloseTo(46_880 / 100_000);
		expect(chunks[24][1]).toBeCloseTo(48_799 / 100_000);
	});
});

describe("an input that stops briefly", () => {
	type Input = "a" | "b";
	type Round = { now: number; inputs: Input[] };
	const mixRounds = (rounds: Round[]) => {
		const pushed = { a: 0, b: 0 };
		const pairs: number[][] = [];
		const recordPair = (sources: Float32Array[]) => {
			pairs.push(sources.map((source) => source[0]));
			return sources[0];
		};
		const mix = new ChannelMix(recordPair);
		for (const { now, inputs } of rounds) {
			for (const input of inputs) {
				mix.add(input, constantChunk(pushed[input]++), now);
			}
			while (mix.nextChunk(["a", "b"], now));
		}
		return { mix, pairs, pushed };
	};
	const steady = (
		from: number,
		count: number,
		inputs: Input[] = ["a", "b"],
	): Round[] =>
		Array.from({ length: count }, (_, index) => ({
			now: from + index * 20,
			inputs,
		}));

	it("keeps the steady input whole when the other comes back after a short gap", () => {
		const { mix, pairs, pushed } = mixRounds([
			...steady(0, 10),
			...steady(200, 6, ["a"]),
			...steady(320, 20),
		]);

		const steadyInput = pairs.map(([a]) => a);
		expect(steadyInput).toEqual([...Array(pushed.a).keys()]);
		expect(mix.queuedFloatsOf("a")).toBe(0);
	});

	it("keeps the steady input whole when the other is back just after the mix stopped waiting", () => {
		const steadyAlone = Array.from({ length: 10 }, (_, index) => ({
			now: 190 + index * 20,
			inputs: ["a"] as Input[],
		}));
		const { mix, pairs, pushed } = mixRounds([
			...steady(0, 10),
			...steadyAlone,
			...steady(382, 20),
		]);

		const steadyInput = pairs.map(([a]) => a);
		expect(steadyInput).toEqual([...Array(pushed.a).keys()]);
		expect(mix.queuedFloatsOf("a")).toBe(0);
	});

	it("keeps the steady input whole when the other comes back with a large-quantum period", () => {
		// With a 2048-frame quantum each recorder period arrives as two or three
		// packets at once, every 42.7ms.
		const periods = (from: number, count: number, inputs: Input[]) =>
			Array.from({ length: count }, (_, index) => ({
				now: Math.round(from + index * 42.7),
				inputs: inputs.flatMap((input) => [input, input]),
			}));
		const { mix, pairs, pushed } = mixRounds([
			...periods(0, 5, ["a", "b"]),
			...periods(213, 4, ["a"]),
			...periods(384, 12, ["a", "b"]),
		]);

		const steadyInput = pairs.map(([a]) => a);
		expect(steadyInput).toEqual([...Array(pushed.a).keys()]);
		expect(mix.queuedFloatsOf("a")).toBeLessThanOrEqual(2 * MIX_CHUNK_FLOATS);
	});

	it("mixes each recorder period once both inputs have it, with an 8192-frame quantum", () => {
		// Each period comes as eight or nine packets at once, every 171ms, and one
		// input's recorder started a period before the other's.
		const quantum = 8192;
		const periodMs = (quantum / 48_000) * 1000;
		const mix = new ChannelMix(mixSamples);
		const carried = { a: 0, b: 0 };
		const pushPeriod = (input: Input, now: number) => {
			carried[input] += quantum;
			for (
				;
				carried[input] >= FRAMES_PER_PACKET;
				carried[input] -= FRAMES_PER_PACKET
			) {
				mix.add(input, constantChunk(0.1), now);
				while (mix.nextChunk(["a", "b"], now));
			}
		};
		pushPeriod("b", 0);
		const unmixedPeriods: number[] = [];
		for (let period = 1; period < 20; period++) {
			const now = Math.round(period * periodMs);
			pushPeriod("a", now);
			pushPeriod("b", now);
			if (mix.queuedFloatsOf("a") >= MIX_CHUNK_FLOATS)
				unmixedPeriods.push(period);
		}

		expect(unmixedPeriods).toEqual([]);
	});

	it.each([
		4096, 8192,
	])("keeps the steady input whole when the other comes back with a %i-frame quantum", (quantum) => {
		const periodMs = (quantum / 48_000) * 1000;
		const pushed = { a: 0, b: 0 };
		const carried = { a: 0, b: 0 };
		const steadyInput: number[] = [];
		const recordSteady = (sources: Float32Array[]) => {
			steadyInput.push(sources[0][0]);
			return sources[0];
		};
		const mix = new ChannelMix(recordSteady);
		const pushPeriod = (input: Input, now: number) => {
			carried[input] += quantum;
			for (
				;
				carried[input] >= FRAMES_PER_PACKET;
				carried[input] -= FRAMES_PER_PACKET
			) {
				const value = input === "a" ? pushed.a++ : 0.5;
				mix.add(input, constantChunk(value), now);
				while (mix.nextChunk(["a", "b"], now));
			}
		};
		for (let period = 0; period < 40; period++) {
			const now = Math.round(period * periodMs);
			pushPeriod("a", now);
			// The other player reopens its stream between tracks.
			const isReopening = period >= 20 && period < 22;
			if (!isReopening) pushPeriod("b", now);
		}

		expect(steadyInput).toEqual([...Array(steadyInput.length).keys()]);
		expect(steadyInput.length).toBeGreaterThan(pushed.a - 20);
	});

	it("loses nothing when a stalled input delivers its backlog", () => {
		const backlog: Round[] = Array.from({ length: 6 }, () => ({
			now: 320,
			inputs: ["b"],
		}));
		const { pairs, pushed } = mixRounds([
			...steady(0, 10),
			...steady(200, 6, ["a"]),
			...backlog,
			...steady(320, 20),
		]);

		expect(pairs).toEqual(
			[...Array(pushed.a).keys()].map((index) => [index, index]),
		);
	});

	it("plays an input's leftover from before a short gap ahead of the silence", () => {
		const halves: number[] = [];
		const recordB = (sources: Float32Array[]) => {
			if (sources.length === 2)
				halves.push(sources[1][0], sources[1][MIX_CHUNK_FLOATS / 2]);
			return sources[0];
		};
		const mix = new ChannelMix(recordB);
		const round = (now: number, inputs: Input[], b = constantChunk(3)) => {
			if (inputs.includes("a")) mix.add("a", constantChunk(1), now);
			if (inputs.includes("b")) mix.add("b", b, now);
			while (mix.nextChunk(["a", "b"], now));
		};
		for (let now = 0; now < 200; now += 20)
			round(now, ["a", "b"], constantChunk(1));
		mix.add("b", new Float32Array(MIX_CHUNK_FLOATS / 2).fill(2), 190);
		for (let now = 200; now < 320; now += 20) round(now, ["a"]);
		for (let now = 320; now < 500; now += 20) round(now, ["a", "b"]);

		const heard = halves.filter((value, index) => value !== halves[index - 1]);
		expect(heard).toEqual([1, 2, 0, 3]);
	});

	it("does not leave one input permanently behind after the other hiccups", () => {
		const mix = new ChannelMix(mixSamples);
		let now = 0;
		const round = (streamIds: string[]) => {
			for (const streamId of streamIds) {
				mix.add(streamId, new Float32Array(MIX_CHUNK_FLOATS), now);
				while (mix.nextChunk(["a", "b"], now));
			}
			now += 20;
		};
		for (let i = 0; i < 10; i++) round(["a", "b"]);
		for (let i = 0; i < 5; i++) round(["a"]);
		for (let i = 0; i < 50; i++) round(["a", "b"]);

		const floatsPerMs = 96;
		expect(mix.queuedFloatsOf("a") / floatsPerMs).toBeLessThanOrEqual(60);
	});

	it("tolerates ordinary jitter between inputs without dropping samples", () => {
		const mix = new ChannelMix(mixSamples);
		mix.add("a", new Float32Array(MIX_CHUNK_FLOATS * 3), 0);
		mix.add("b", new Float32Array(MIX_CHUNK_FLOATS), 0);

		mix.nextChunk(["a", "b"], 0);

		expect(mix.queuedFloatsOf("a")).toBe(MIX_CHUNK_FLOATS * 2);
	});

	it("loses nothing when a stalled input delivers its backlog", () => {
		const mix = new ChannelMix(mixSamples);
		let now = 0;
		const pushBoth = () => {
			for (const streamId of ["a", "b"]) {
				mix.add(streamId, new Float32Array(MIX_CHUNK_FLOATS), now);
				while (mix.nextChunk(["a", "b"], now));
			}
			now += 20;
		};
		for (let i = 0; i < 10; i++) pushBoth();
		const skew = () => mix.queuedFloatsOf("b") - mix.queuedFloatsOf("a");
		const skewBeforeStall = skew();
		for (let i = 0; i < 7; i++) {
			mix.add("b", new Float32Array(MIX_CHUNK_FLOATS), now);
			now += 20;
		}
		for (let i = 0; i < 7; i++) {
			mix.add("a", new Float32Array(MIX_CHUNK_FLOATS), now);
			while (mix.nextChunk(["a", "b"], now));
		}
		for (let i = 0; i < 20; i++) pushBoth();

		expect(skew()).toBe(skewBeforeStall);
	});
});
