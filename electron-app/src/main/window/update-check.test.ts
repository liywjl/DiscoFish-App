import { app, dialog, shell } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	app: { isPackaged: false, getVersion: () => "1.0.0" },
	dialog: { showMessageBox: vi.fn() },
	shell: { openExternal: vi.fn() },
}));

import { parseUpdateResponse, releasePlatform } from "./update-check";

describe("update checks", () => {
	const release = {
		updateAvailable: true,
		latestVersion: "1.1.0",
		downloadUrl: "https://discofishapp.com/download",
	};
	const fetchMock = vi.fn();

	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
		Object.assign(app, { isPackaged: true });
		vi.stubGlobal("fetch", fetchMock);
		fetchMock.mockResolvedValue({ ok: true, json: async () => release });
	});

	afterEach(() => {
		Object.assign(app, { isPackaged: false });
		vi.unstubAllGlobals();
	});

	it("checks silently and lets the user open the same download again", async () => {
		const { checkForUpdates, openUpdateDownload } = await import(
			"./update-check"
		);
		const status = await checkForUpdates();
		expect(status.update?.latestVersion).toBe("1.1.0");
		expect(status.lastUpdateCheckAt).toEqual(expect.any(Number));
		expect(dialog.showMessageBox).not.toHaveBeenCalled();
		expect(shell.openExternal).not.toHaveBeenCalled();
		await openUpdateDownload();
		await openUpdateDownload();
		expect(shell.openExternal).toHaveBeenCalledTimes(2);
		expect(shell.openExternal).toHaveBeenLastCalledWith(release.downloadUrl);
	});

	it("shares concurrent checks and retains the download after a failed check", async () => {
		const { checkForUpdates } = await import("./update-check");
		const first = checkForUpdates();
		expect(checkForUpdates()).toBe(first);
		const known = await first;
		expect(fetchMock).toHaveBeenCalledOnce();
		fetchMock.mockRejectedValueOnce(new Error("offline"));
		const failed = await checkForUpdates();
		expect(failed.update).toEqual(known.update);
		expect(failed.lastUpdateCheckAt).toBe(known.lastUpdateCheckAt);
		expect(failed.error).toContain("Try again");
		fetchMock.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ updateAvailable: false }),
		});
		expect((await checkForUpdates()).update).toBeNull();
	});

	it("rejects untrusted releases and cannot open a download before detection", async () => {
		const { checkForUpdates, openUpdateDownload } = await import(
			"./update-check"
		);
		fetchMock.mockResolvedValueOnce({
			ok: true,
			json: async () => ({
				...release,
				downloadUrl: "https://evil.example/update",
			}),
		});
		expect((await checkForUpdates()).error).not.toBeNull();
		await expect(openUpdateDownload()).rejects.toThrow("No update");
		expect(shell.openExternal).not.toHaveBeenCalled();
	});

	it("skips development builds", async () => {
		Object.assign(app, { isPackaged: false });
		const { checkForUpdates } = await import("./update-check");
		expect((await checkForUpdates()).supported).toBe(false);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe("releasePlatform", () => {
	it("maps darwin by arch", () => {
		expect(releasePlatform("darwin", "arm64")).toBe("macos-arm64");
		expect(releasePlatform("darwin", "x64")).toBe("macos-x64");
	});

	it("maps win32 and linux", () => {
		expect(releasePlatform("win32", "x64")).toBe("windows");
		expect(releasePlatform("linux", "x64")).toBe("linux");
	});

	it("returns null for unknown platforms", () => {
		expect(releasePlatform("freebsd", "x64")).toBeNull();
	});
});

describe("parseUpdateResponse", () => {
	const valid = {
		updateAvailable: true,
		latestVersion: "1.1.0",
		downloadUrl: "https://downloads.discofishapp.com/releases/x.dmg",
		releaseNotes: "Fixes",
	};

	it("accepts a well-formed update", () => {
		expect(parseUpdateResponse(valid)).toEqual({
			latestVersion: "1.1.0",
			downloadUrl: "https://downloads.discofishapp.com/releases/x.dmg",
			releaseNotes: "Fixes",
		});
	});

	it("tolerates null release notes", () => {
		expect(
			parseUpdateResponse({ ...valid, releaseNotes: null })?.releaseNotes,
		).toBeNull();
	});

	it("returns null when no update is available", () => {
		expect(parseUpdateResponse({ updateAvailable: false })).toBeNull();
	});

	it("refuses non-https download URLs", () => {
		expect(() =>
			parseUpdateResponse({ ...valid, downloadUrl: "http://evil.example/x" }),
		).toThrow();
		expect(() =>
			parseUpdateResponse({ ...valid, downloadUrl: "file:///etc/passwd" }),
		).toThrow();
	});

	// The URL goes to shell.openExternal, so https alone is not enough: it has
	// to be our host, or whoever answers for the update API picks the page.
	it("refuses https download URLs on other hosts", () => {
		for (const downloadUrl of [
			"https://evil.example/x.dmg",
			"https://discofishapp.com.evil.example/x.dmg",
			"https://notdiscofishapp.com/x.dmg",
		]) {
			expect(() => parseUpdateResponse({ ...valid, downloadUrl })).toThrow();
		}
	});

	it("accepts the apex host and its subdomains", () => {
		for (const downloadUrl of [
			"https://discofishapp.com/x.dmg",
			"https://downloads.discofishapp.com/x.dmg",
		]) {
			expect(parseUpdateResponse({ ...valid, downloadUrl })?.downloadUrl).toBe(
				downloadUrl,
			);
		}
	});

	it("refuses malformed bodies", () => {
		expect(() => parseUpdateResponse(null)).toThrow();
		expect(() => parseUpdateResponse("nope")).toThrow();
		expect(() => parseUpdateResponse({ updateAvailable: true })).toThrow();
	});
});
