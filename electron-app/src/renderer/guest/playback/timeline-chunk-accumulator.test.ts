import { describe, expect, it } from "vitest";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import { createChunkAccumulator } from "./timeline-chunk-accumulator";

function packet(firstFrameIndex: number, frames: number, fill = 0) {
	const timeline: TimelineAudioMetadata = {
		timelineKind: "channel",
		codec: "pcm",
		timelineId: "red",
		firstFrameIndex,
		frameCount: frames,
		sampleRate: 48000,
		channels: 1,
		serverTimeMs: 1000,
	};
	return { timeline, samples: new Float32Array(frames).fill(fill), frames };
}

function push(
	accumulator: ReturnType<typeof createChunkAccumulator>,
	{ timeline, samples, frames }: ReturnType<typeof packet>,
) {
	return accumulator.push(timeline, samples, frames);
}

describe("createChunkAccumulator", () => {
	it("holds contiguous packets until the chunk reaches the minimum size", () => {
		const accumulator = createChunkAccumulator(4);

		expect(push(accumulator, packet(0, 2, 1))).toEqual([]);
		const [chunk] = push(accumulator, packet(2, 2, 2));

		expect(chunk.key).toBe("channel:red");
		expect(chunk.timeline.firstFrameIndex).toBe(0);
		expect(chunk.timeline.frameCount).toBe(4);
		expect(chunk.samples).toEqual(new Float32Array([1, 1, 2, 2]));
		expect(accumulator.pendingSampleCount(packet(4, 1).timeline)).toBe(0);
	});

	it("releases the pending chunk when the next packet skips ahead", () => {
		const accumulator = createChunkAccumulator(4);
		push(accumulator, packet(0, 2, 1));

		const ready = push(accumulator, packet(10, 2, 2));

		expect(ready).toHaveLength(1);
		expect(ready[0].timeline.firstFrameIndex).toBe(0);
		expect(ready[0].samples).toEqual(new Float32Array([1, 1]));
		expect(accumulator.pendingSampleCount(packet(10, 2).timeline)).toBe(2);
	});

	it("releases both chunks when a skipped-ahead packet is already large enough", () => {
		const accumulator = createChunkAccumulator(4);
		push(accumulator, packet(0, 2, 1));

		const ready = push(accumulator, packet(10, 4, 2));

		expect(ready.map((chunk) => chunk.timeline.firstFrameIndex)).toEqual([
			0, 10,
		]);
	});

	it("drops pending audio on clear", () => {
		const accumulator = createChunkAccumulator(4);
		push(accumulator, packet(0, 2));

		accumulator.clear();

		expect(accumulator.pendingSampleCount(packet(0, 2).timeline)).toBe(0);
	});
});
