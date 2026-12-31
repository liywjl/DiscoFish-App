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

		stops.stopIfUnused("app_1");

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("app_1");
	});

	it("keeps a capture that a start put to use", () => {
		const { inUse, sendStop, stops } = setup();
		const release = stops.holdDuringStart((id) => id === "app_1");

		stops.stopIfUnused("app_1");
		inUse.add("app_1");
		release();

		expect(sendStop).not.toHaveBeenCalled();
	});

	it("stops the capture once a start leaves it unused", () => {
		const { sendStop, stops } = setup();
		const release = stops.holdDuringStart((id) => id === "app_1");

		stops.stopIfUnused("app_1");
		expect(sendStop).not.toHaveBeenCalled();
		release();

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("app_1");
	});

	it("waits for every start of the same capture", () => {
		const { sendStop, stops } = setup();
		const isApp = (id: string) => id === "app_1";
		const releaseFirst = stops.holdDuringStart(isApp);
		const releaseSecond = stops.holdDuringStart(isApp);

		stops.stopIfUnused("app_1");
		releaseFirst();
		expect(sendStop).not.toHaveBeenCalled();
		releaseSecond();

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("app_1");
	});

	it("does not delay stopping other captures", () => {
		const { sendStop, stops } = setup();
		stops.holdDuringStart((id) => id === "app_1");

		stops.stopIfUnused("app_2");

		expect(sendStop).toHaveBeenCalledExactlyOnceWith("app_2");
	});
});
