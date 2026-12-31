import { describe, expect, it } from "vitest";
import { toAppOptions } from "./app-options";

describe("source identity", () => {
	it("keeps identity when a window title changes", () => {
		const win = {
			id: 22,
			appPid: 202,
			appName: "AU Lab",
			title: "Untitled",
		};
		const before = toAppOptions([win])[0];
		const after = toAppOptions([{ ...win, title: "Mix 2" }])[0];
		expect(after.id).toBe(before.id);
		expect(after.name).not.toBe(before.name);
	});
	it("uses a readable fallback for missing app names", () => {
		const option = toAppOptions([
			{
				id: 22,
				appPid: 202,
				appName: "undefined",
				title: "Untitled",
			},
		])[0];
		expect(option.name).toBe("Unknown app (PID 202) - Untitled");
		expect(option.id).toBe("app_22");
	});
});
