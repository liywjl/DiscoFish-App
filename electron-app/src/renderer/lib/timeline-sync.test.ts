import { describe, expect, it } from "vitest";
import type { TimelineChunk } from "./timeline-chunk-accumulator";
import { createTimelineSync, type TimelineChunkContext } from "./timeline-sync";

const CONTEXT: TimelineChunkContext = {
	currentTime: 10,
	nowMs: 1000,
	estimate: { serverOffsetMs: 0, rttMs: 1, clientMidpointMs: 1000 },
	targetDelaySeconds: 1.5,
	nextPlayTime: 0,
	isResyncAllowed: true,
};

function chunk(firstFrameIndex: number, serverTimeMs = 1000): TimelineChunk {
	return {
		key: "channel:red",
		timeline: {
			timelineKind: "channel",
			timelineId: "red",
			firstFrameIndex,
			frameCount: 4800,
			sampleRate: 48000,
			channels: 2,
			serverTimeMs,
		},
		samples: new Float32Array(9600),
	};
}

// Chromium renders a whole output buffer at once, so currentTime moves in steps of
// one buffer: 4096 frames on a Linux graph with a large quantum.
const RENDER_PERIOD_S = 4096 / 48000;

function renderedTimeAt(nowMs: number) {
	const elapsedS = (nowMs - CONTEXT.nowMs) / 1000;
	const periods = Math.floor(elapsedS / RENDER_PERIOD_S);
	return CONTEXT.currentTime + periods * RENDER_PERIOD_S;
}

// A listener hears steady audio, which arrives at all points of its render
// period, then a 3s pause, and the first chunk after it arrives the given
// fraction of a render period after currentTime last moved.
function startAfterPause(arrivalPhase: number) {
	const timelineSync = createTimelineSync();
	let nextPlayTime = 0;
	const plan = (frame: number, nowMs: number) => {
		const planned = timelineSync.planChunk(chunk(frame), {
			...CONTEXT,
			currentTime: renderedTimeAt(nowMs),
			nowMs,
			nextPlayTime,
		});
		if (planned.kind === "schedule") nextPlayTime = planned.startTime + 0.1;
		return planned;
	};
	const steadyChunks = 50;
	for (let i = 0; i < steadyChunks; i++) plan(i * 4800, 1000 + i * 100 + 7);
	const pauseEndMs = 1000 + steadyChunks * 100 + 3000;
	const periodMs = RENDER_PERIOD_S * 1000;
	const renderedAtMs =
		1000 + Math.ceil((pauseEndMs - 1000) / periodMs) * periodMs;
	return plan(
		steadyChunks * 4800 + 3 * 48000,
		renderedAtMs + arrivalPhase * periodMs,
	);
}

describe("createTimelineSync", () => {
	it("anchors the timeline on its first chunk and derives later targets from frame indices", () => {
		const timelineSync = createTimelineSync();
		timelineSync.planChunk(chunk(0), CONTEXT);

		const later = timelineSync.planChunk(chunk(48000, 9999), CONTEXT);

		expect(later).toMatchObject({ kind: "schedule", startTime: 12.5 });
	});

	it("starts at its target when the frames before a chunk never came", () => {
		const timelineSync = createTimelineSync();
		timelineSync.planChunk(chunk(0), CONTEXT);

		const afterBreak = timelineSync.planChunk(chunk(4800 + 9600), {
			...CONTEXT,
			nextPlayTime: 11.6,
		});

		expect(afterBreak).toMatchObject({ kind: "schedule", startTime: 11.8 });
	});

	it("appends across a skip too small to hear, leaving it to drift correction", () => {
		const timelineSync = createTimelineSync();
		timelineSync.planChunk(chunk(0), CONTEXT);

		const next = timelineSync.planChunk(chunk(4800 + 480), {
			...CONTEXT,
			nextPlayTime: 11.6,
		});

		expect(next).toMatchObject({ kind: "schedule", startTime: 11.6 });
	});

	it("appends a contiguous chunk to the queue", () => {
		const timelineSync = createTimelineSync();
		timelineSync.planChunk(chunk(0), CONTEXT);

		const next = timelineSync.planChunk(chunk(4800), {
			...CONTEXT,
			nextPlayTime: 11.59,
		});

		expect(next).toMatchObject({ kind: "schedule", startTime: 11.59 });
	});

	it("keeps lateness and drift readings for the last chunk", () => {
		const timelineSync = createTimelineSync();

		timelineSync.planChunk(chunk(0), {
			...CONTEXT,
			currentTime: 11.8,
			nowMs: 2800,
		});

		expect(timelineSync.readings.lastChunkLatenessMs).toBeCloseTo(300);
		expect(timelineSync.readings.driftMs).toBeCloseTo(-300);
	});

	it("keeps misses across a tracking restart but not across a reset", () => {
		const timelineSync = createTimelineSync();
		timelineSync.planChunk(chunk(0), CONTEXT);
		timelineSync.recordMiss();

		timelineSync.restartTracking();
		expect(timelineSync.readings.misses).toBe(1);
		const reanchored = timelineSync.planChunk(chunk(48000, 1000), CONTEXT);
		expect(reanchored).toMatchObject({ startTime: 11.5 });

		timelineSync.reset();
		expect(timelineSync.readings.misses).toBe(0);
	});

	it("passes samples through untouched until drift correction engages", () => {
		const timelineSync = createTimelineSync();
		const samples = new Float32Array(9600);

		expect(timelineSync.prepareSamples(samples, 2, 1, 0)).toBe(samples);
		expect(timelineSync.prepareSamples(samples, 2, 1.005, 4800)).not.toBe(
			samples,
		);
		expect(timelineSync.prepareSamples(samples, 2, 1, 9600)).not.toBe(samples);
	});

	it("resumes at the same moment wherever in its render period the audio arrives", () => {
		const justRendered = startAfterPause(0.02);
		const aboutToRender = startAfterPause(0.95);

		expect(justRendered.kind).toBe("schedule");
		expect(aboutToRender.kind).toBe("schedule");
		if (justRendered.kind !== "schedule" || aboutToRender.kind !== "schedule")
			return;
		expect(aboutToRender.startTime).toBeCloseTo(justRendered.startTime, 2);
	});
});
