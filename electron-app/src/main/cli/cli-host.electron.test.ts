// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const electronLoads = vi.hoisted(() => [] as string[]);
vi.mock("electron", () => {
	electronLoads.push("electron");
	return {};
});

describe("headless host", () => {
	it("does not load Electron, whose package downloads its binary on load", async () => {
		await import("./cli-host");

		expect(electronLoads).toEqual([]);
	});
});
