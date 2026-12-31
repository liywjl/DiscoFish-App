import { describe, expect, it } from "vitest";
import {
	appliedCaptureKey,
	hasCaptureChange,
	stereoPairStarts,
} from "./device-capture";

const device = { id: 1, uid: "interface", name: "Interface", channelCount: 6 };

describe("stereoPairStarts", () => {
	it("offers every complete pair and none for mono devices", () => {
		expect(stereoPairStarts(6)).toEqual([1, 3, 5]);
		expect(stereoPairStarts(5)).toEqual([1, 3]);
		expect(stereoPairStarts(1)).toEqual([]);
	});
});

describe("hasCaptureChange", () => {
	const applied = {
		kind: "device" as const,
		deviceUID: "interface",
		firstChannel: 3,
	};

	it("treats returning to application audio as a change only when a pair is applied", () => {
		expect(hasCaptureChange(applied, { deviceMode: false, pair: 1 })).toBe(
			true,
		);
		expect(hasCaptureChange(undefined, { deviceMode: false, pair: 1 })).toBe(
			false,
		);
	});

	it("requires a valid, different pair", () => {
		expect(
			hasCaptureChange(applied, { deviceMode: true, device, pair: 3 }),
		).toBe(false);
		expect(
			hasCaptureChange(applied, { deviceMode: true, device, pair: 5 }),
		).toBe(true);
		expect(
			hasCaptureChange(applied, { deviceMode: true, device, pair: 6 }),
		).toBe(false);
		expect(hasCaptureChange(undefined, { deviceMode: true, pair: 1 })).toBe(
			false,
		);
	});
});

it("changes the settings key whenever the applied capture changes", () => {
	const detail = {
		name: "App",
		pid: 1,
		streamId: "device_1_3",
		source: {
			kind: "device" as const,
			deviceUID: "interface",
			firstChannel: 3,
		},
	};
	const moved = {
		...detail,
		source: {
			kind: "device" as const,
			deviceUID: "interface",
			firstChannel: 5,
		},
	};
	expect(appliedCaptureKey("window_1", detail)).not.toBe(
		appliedCaptureKey("window_1", moved),
	);
	expect(appliedCaptureKey("window_1", detail)).toBe(
		appliedCaptureKey("window_1", { ...detail }),
	);
});
