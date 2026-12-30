// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	desktopCapturer: { getSources: vi.fn() },
	session: { defaultSession: { setDisplayMediaRequestHandler: vi.fn() } },
}));

import { createCaptureBackend } from ".";

const options = {
	serverPort: 3456,
	controlToken: "token",
	defaultHelperPath: () => "/missing/AudioCapture",
};

describe("createCaptureBackend", () => {
	it("offers every source kind behind macOS permissions on a Mac", () => {
		expect(createCaptureBackend(options, "darwin").capabilities).toEqual({
			sourceKinds: ["windows", "microphones", "devices"],
			macosPermissions: true,
			headless: true,
		});
	});

	it("captures windows headlessly on Linux", () => {
		expect(createCaptureBackend(options, "linux").capabilities).toEqual({
			sourceKinds: ["windows"],
			macosPermissions: false,
			headless: true,
		});
	});

	it("rejects a macOS helper path on Linux", () => {
		expect(() =>
			createCaptureBackend({ ...options, helperPath: "/x" }, "linux"),
		).toThrow("macOS capture executable");
	});

	it("needs the desktop app on Windows", () => {
		expect(createCaptureBackend(options, "win32").capabilities.headless).toBe(
			false,
		);
	});

	it("only resolves the macOS helper location when the Mac backend needs it", () => {
		const defaultHelperPath = vi.fn(() => "/missing/AudioCapture");
		createCaptureBackend({ ...options, defaultHelperPath }, "linux");
		expect(defaultHelperPath).not.toHaveBeenCalled();
		createCaptureBackend(
			{ ...options, defaultHelperPath, helperPath: "/custom" },
			"darwin",
		);
		expect(defaultHelperPath).not.toHaveBeenCalled();
	});
});
