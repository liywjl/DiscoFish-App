import { describe, expect, it } from "vitest";
import {
	claimTimelineFrames,
	getTimelineKey,
	resetTimelineCounter,
	type TimelineCounter,
} from "./timeline";

const NOW_MS = 1000;

function firstFrame(
	counters: Map<string, TimelineCounter>,
	key: string,
	frames: number,
) {
	return claimTimelineFrames(counters, key, frames, NOW_MS).firstFrameIndex;
}

describe("timeline frame counters", () => {
	it("claims monotonically increasing frame ranges per timeline", () => {
		const counters = new Map<string, TimelineCounter>();
		const key = getTimelineKey("channel", "ch_1");

		expect(firstFrame(counters, key, 480)).toBe(0);
		expect(firstFrame(counters, key, 960)).toBe(480);
		expect(firstFrame(counters, key, 240)).toBe(1440);
	});

	it("keeps stream and channel timelines independent", () => {
		const counters = new Map<string, TimelineCounter>();
		const streamKey = getTimelineKey("stream", "window_1");
		const channelKey = getTimelineKey("channel", "ch_1");

		expect(firstFrame(counters, streamKey, 480)).toBe(0);
		expect(firstFrame(counters, channelKey, 480)).toBe(0);
		expect(firstFrame(counters, streamKey, 480)).toBe(480);
	});

	it("resets retired timelines", () => {
		const counters = new Map<string, TimelineCounter>();
		const key = getTimelineKey("stream", "window_1");

		firstFrame(counters, key, 480);
		resetTimelineCounter(counters, "stream", "window_1");

		expect(firstFrame(counters, key, 480)).toBe(0);
	});

	it("claims debug tone sized packets as contiguous frame ranges", () => {
		const counters = new Map<string, TimelineCounter>();
		const key = getTimelineKey("stream", "debug_tone_440hz");
		const framesPerPacket = 4800;

		const firstFrameIndices = Array.from({ length: 5 }, () =>
			firstFrame(counters, key, framesPerPacket),
		);

		expect(firstFrameIndices).toEqual([0, 4800, 9600, 14400, 19200]);
	});

	it("does not move a timeline counter backward for invalid frame claims", () => {
		const counters = new Map<string, TimelineCounter>();
		const key = getTimelineKey("stream", "window_1");

		expect(firstFrame(counters, key, 480)).toBe(0);
		expect(firstFrame(counters, key, -480)).toBe(480);
		expect(firstFrame(counters, key, 480)).toBe(480);
	});
});
