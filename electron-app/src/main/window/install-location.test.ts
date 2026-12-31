// @vitest-environment node
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, dialog } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offerMoveToApplications } from "./install-location";

vi.mock("electron", () => ({
	app: {
		isPackaged: true,
		isInApplicationsFolder: vi.fn(),
		getPath: vi.fn(),
		moveToApplicationsFolder: vi.fn(),
	},
	dialog: { showMessageBoxSync: vi.fn() },
}));

let profile: string;

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
	app.isPackaged = true;
	profile = mkdtempSync(path.join(os.tmpdir(), "discofish-install-test-"));
	vi.mocked(app.getPath).mockReturnValue(path.join(profile, "user-data"));
	vi.mocked(app.isInApplicationsFolder).mockReturnValue(false);
	vi.mocked(dialog.showMessageBoxSync).mockReturnValue(0);
	vi.mocked(app.moveToApplicationsFolder).mockReturnValue(true);
});

afterEach(() => {
	vi.restoreAllMocks();
	rmSync(profile, { recursive: true, force: true });
});

describe("first-launch installation", () => {
	it.each(["linux", "win32"] as const)("skips %s", (platform) => {
		vi.spyOn(process, "platform", "get").mockReturnValue(platform);
		expect(offerMoveToApplications()).toBe(false);
		expect(app.isInApplicationsFolder).not.toHaveBeenCalled();
		expect(dialog.showMessageBoxSync).not.toHaveBeenCalled();
	});

	it("skips development builds", () => {
		app.isPackaged = false;
		expect(offerMoveToApplications()).toBe(false);
		expect(dialog.showMessageBoxSync).not.toHaveBeenCalled();
	});

	it("skips an app already in Applications", () => {
		vi.mocked(app.isInApplicationsFolder).mockReturnValue(true);
		expect(offerMoveToApplications()).toBe(false);
		expect(dialog.showMessageBoxSync).not.toHaveBeenCalled();
	});

	it("moves on acceptance and signals startup to stop for the relaunch", () => {
		expect(offerMoveToApplications()).toBe(true);
		expect(app.moveToApplicationsFolder).toHaveBeenCalledOnce();
		expect(
			existsSync(
				path.join(profile, "user-data", "install-location-prompt-shown"),
			),
		).toBe(true);
	});

	it("remembers declining and makes Escape keep the current location", () => {
		vi.mocked(dialog.showMessageBoxSync).mockReturnValue(1);
		expect(offerMoveToApplications()).toBe(false);
		expect(offerMoveToApplications()).toBe(false);
		expect(dialog.showMessageBoxSync).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ cancelId: 1 }),
		);
		expect(app.moveToApplicationsFolder).not.toHaveBeenCalled();
	});

	it("continues startup when macOS authorization is cancelled", () => {
		vi.mocked(app.moveToApplicationsFolder).mockReturnValue(false);
		expect(offerMoveToApplications()).toBe(false);
	});

	it("explains a failed move and continues startup", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.mocked(app.moveToApplicationsFolder).mockImplementation(() => {
			throw new Error("Copy failed");
		});
		expect(offerMoveToApplications()).toBe(false);
		expect(dialog.showMessageBoxSync).toHaveBeenLastCalledWith(
			expect.objectContaining({ type: "warning" }),
		);
	});

	it("still offers the move if the choice cannot be saved", () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.mocked(app.getPath).mockReturnValue("/dev/null/discofish");
		expect(offerMoveToApplications()).toBe(true);
		expect(app.moveToApplicationsFolder).toHaveBeenCalledOnce();
	});

	it.each([
		["exists", "Replace"],
		["existsAndRunning", "Open Installed App"],
	])("confirms the %s conflict before resolving it", (conflictType, action) => {
		offerMoveToApplications();
		const options = vi.mocked(app.moveToApplicationsFolder).mock.calls[0][0];
		const confirm = options?.conflictHandler;
		expect(confirm).toBeTypeOf("function");
		expect(confirm?.(conflictType)).toBe(false);
		expect(dialog.showMessageBoxSync).toHaveBeenLastCalledWith(
			expect.objectContaining({ buttons: ["Cancel", action], cancelId: 0 }),
		);
		vi.mocked(dialog.showMessageBoxSync).mockReturnValue(1);
		expect(confirm?.(conflictType)).toBe(true);
	});
});
