import { expect, it } from "vitest";
import { TimelinePosition } from "./timeline-position";

const NOW_MS = 1000;

it("places packets one after another", () => {
	const position = new TimelinePosition(NOW_MS);

	expect(position.claim(480, NOW_MS)).toEqual({
		firstFrameIndex: 0,
		serverTimeMs: NOW_MS,
	});
	expect(position.claim(960, NOW_MS)).toEqual({
		firstFrameIndex: 480,
		serverTimeMs: NOW_MS + 10,
	});
	expect(position.claim(240, NOW_MS).firstFrameIndex).toBe(1440);
});

it("does not move backward for an invalid frame count", () => {
	const position = new TimelinePosition(NOW_MS);
	position.claim(480, NOW_MS);
	position.claim(-480, NOW_MS);

	expect(position.claim(480, NOW_MS).firstFrameIndex).toBe(480);
});

it("moves to the wall clock after a pause", () => {
	const position = new TimelinePosition(NOW_MS);
	position.claim(480, NOW_MS);
	const resumedAtMs = NOW_MS + 5000;

	expect(position.startsAfterGap(resumedAtMs)).toBe(true);
	expect(position.claimAfterPause(480, resumedAtMs).serverTimeMs).toBe(
		resumedAtMs,
	);
});
