import { describe, expect, it, vi } from "vitest";
import { createCaptureStops } from "./capture-stops";

function setup() {
	const inUse = new Set<string>();
	const sendStop = vi.fn();
	const stops = createCaptureStops({
		isCaptureInUse: (streamId) => inUse.has(streamId),
		sendStop,
	});
	return { inUse, sendStop, stops };
}

describe("createCaptureStops", () => {
	it("stops an unused capture straight away", () => {
		const { sendStop, stops } = setup();

		stops.stopIfUnused("window_1");

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("window_1");
	});

	it("keeps a capture that a start put to use", () => {
		const { inUse, sendStop, stops } = setup();
		const release = stops.holdDuringStart((id) => id === "window_1");

		stops.stopIfUnused("window_1");
		inUse.add("window_1");
		release();

		expect(sendStop).not.toHaveBeenCalled();
	});

	it("stops the capture once a start leaves it unused", () => {
		const { sendStop, stops } = setup();
		const release = stops.holdDuringStart((id) => id === "window_1");

		stops.stopIfUnused("window_1");
		expect(sendStop).not.toHaveBeenCalled();
		release();

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("window_1");
	});

	it("waits for every start of the same capture", () => {
		const { sendStop, stops } = setup();
		const isWindow = (id: string) => id === "window_1";
		const releaseFirst = stops.holdDuringStart(isWindow);
		const releaseSecond = stops.holdDuringStart(isWindow);

		stops.stopIfUnused("window_1");
		releaseFirst();
		expect(sendStop).not.toHaveBeenCalled();
		releaseSecond();

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("window_1");
	});

	it("does not delay stopping other captures", () => {
		const { sendStop, stops } = setup();
		stops.holdDuringStart((id) => id === "window_1");

		stops.stopIfUnused("window_2");

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("window_2");
	});
});
