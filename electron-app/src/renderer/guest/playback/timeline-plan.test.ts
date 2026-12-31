import { assert, describe, expect, it } from "vitest";
import { createDriftControllerState } from "./drift-controller";
import {
	getMonotonicTimelineStartTime,
	planTimelineChunk,
	type TimelinePlanInput,
} from "./timeline-plan";

function plan(overrides: Partial<TimelinePlanInput>) {
	return planTimelineChunk({
		currentTime: 10,
		targetTime: 11.5,
		nextPlayTime: 0,
		drift: createDriftControllerState(),
		isResyncAllowed: true,
		...overrides,
	});
}

describe("planTimelineChunk", () => {
	it("drops chunks that arrive more than 250ms after their slot", () => {
		const result = plan({ currentTime: 12, targetTime: 11.7 });

		expect(result.kind).toBe("late");
		expect(result.latenessMs).toBeCloseTo(300);
		expect(result.timelineDriftMs).toBeCloseTo(-300);
	});

	it("starts the first chunk at its timeline target", () => {
		const result = plan({});

		expect(result).toMatchObject({ kind: "schedule", startTime: 11.5 });
		expect(result.latenessMs).toBe(0);
	});

	it("appends to a live queue and corrects small drift gradually", () => {
		const result = plan({ nextPlayTime: 11.52 });

		expect(result).toMatchObject({ kind: "schedule", startTime: 11.52 });
		assert(result.kind === "schedule");
		expect(result.drift.shouldHardResync).toBe(false);
		expect(result.drift.isCorrecting).toBe(true);
		expect(result.drift.playbackRate).toBeGreaterThan(1);
	});

	it("measures drift from the target once a gap has drained the queue", () => {
		const result = plan({
			currentTime: 13,
			targetTime: 14.5,
			nextPlayTime: 11.6,
		});

		expect(result).toMatchObject({ kind: "schedule", startTime: 14.5 });
		assert(result.kind === "schedule");
		expect(result.drift.smoothedErrorMs).toBe(0);
	});

	it("starts a chunk after a break in the frames at its target", () => {
		const result = plan({
			nextPlayTime: 11.4,
			targetTime: 11.6,
			followsBreak: true,
		});

		expect(result).toMatchObject({ kind: "schedule", startTime: 11.6 });
	});

	it("appends a contiguous chunk even when its target has moved ahead", () => {
		const result = plan({
			nextPlayTime: 11.4,
			targetTime: 11.6,
			followsBreak: false,
		});

		expect(result).toMatchObject({ kind: "schedule", startTime: 11.4 });
	});

	it("asks for a resync when the live queue is far from the timeline", () => {
		expect(plan({ nextPlayTime: 12.5 }).kind).toBe("resync");
	});

	it("keeps scheduling a far-off chunk while resyncs are cooling down", () => {
		const result = plan({ nextPlayTime: 12.5, isResyncAllowed: false });

		expect(result).toMatchObject({ kind: "schedule", startTime: 12.5 });
	});
});

describe("getMonotonicTimelineStartTime", () => {
	it("keeps timeline starts monotonic to avoid overlapping contiguous chunks", () => {
		expect(getMonotonicTimelineStartTime(10, 10.95, 11)).toBe(11);
		expect(getMonotonicTimelineStartTime(10, 11.25, 11)).toBe(11);
		expect(getMonotonicTimelineStartTime(10, 9.95, 0)).toBe(10);
	});

	it("leaves a real break in the audio on the timeline", () => {
		expect(getMonotonicTimelineStartTime(10, 11.8, 11)).toBe(11.8);
	});

	it("does not insert silence when a clock estimate advances between chunks", () => {
		let next = 11.5;
		for (let i = 0; i < 100; i++) {
			const target = next + (i % 3) * 0.001;
			const start = getMonotonicTimelineStartTime(10 + i * 0.1, target, next);
			expect(start).toBe(next);
			next = start + 0.1;
		}
	});
});
