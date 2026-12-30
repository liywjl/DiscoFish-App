import { describe, expect, it } from "vitest";
import { RollingWindow } from "./rolling-window";

describe("RollingWindow", () => {
	it("reports zero before any value arrives", () => {
		const window = new RollingWindow(3);
		expect(window.average).toBe(0);
		expect(window.max).toBe(0);
	});

	it("averages and maximises only the most recent values", () => {
		const window = new RollingWindow(3);
		for (const value of [30, 1, 2, 3]) window.push(value);
		expect(window.average).toBe(2);
		expect(window.max).toBe(3);
	});
});
