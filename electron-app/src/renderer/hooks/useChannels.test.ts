import { describe, expect, it } from "vitest";
import { windowsToInputOptions } from "./useChannels";

describe("source identity", () => {
	it("keeps identity when a window title changes", () => {
		const win = {
			windowID: 22,
			ownerPID: 202,
			ownerAppName: "AU Lab",
			title: "Untitled",
		};
		const before = windowsToInputOptions([win])[0];
		const after = windowsToInputOptions([{ ...win, title: "Mix 2" }])[0];
		expect(after.id).toBe(before.id);
		expect(after.name).not.toBe(before.name);
	});
	it("uses a readable fallback for missing app names", () => {
		const option = windowsToInputOptions([
			{
				windowID: 22,
				ownerPID: 202,
				ownerAppName: "undefined",
				title: "Untitled",
			},
		])[0];
		expect(option.name).toBe("Unknown app (PID 202) - Untitled");
		expect(option.id).toBe("window_22");
	});
});
