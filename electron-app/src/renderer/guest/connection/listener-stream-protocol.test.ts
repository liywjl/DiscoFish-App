import { describe, expect, it } from "vitest";
import { timelineMetadata } from "../../testing/fake-stream-socket";
import { createPageClock, transferablesOf } from "./listener-stream-protocol";

describe("createPageClock", () => {
	it("maps worker time onto the page's performance.now() timeline", () => {
		let workerNow = 5;
		const pageNow = createPageClock(1_700_000_000_000, {
			timeOrigin: 1_700_000_000_250.5,
			now: () => workerNow,
		});

		expect(pageNow()).toBeCloseTo(255.5, 6);
		workerNow = 15.25;
		expect(pageNow()).toBeCloseTo(265.75, 6);
	});
});

describe("transferablesOf", () => {
	it("transfers audio buffers and nothing else", () => {
		const audio = new ArrayBuffer(8);

		expect(
			transferablesOf({ type: "audio", audio, metadata: timelineMetadata() }),
		).toEqual([audio]);
		expect(transferablesOf({ type: "closed", code: 1000 })).toEqual([]);
	});
});
