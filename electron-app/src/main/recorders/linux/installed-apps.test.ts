// @vitest-environment node
import fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDesktopApps, withProcessNames } from "./installed-apps";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("loadDesktopApps", () => {
	it("reuses parsed entries until the directory changes", async () => {
		const directory = await fsp.mkdtemp(path.join(tmpdir(), "desktop-apps-"));
		const writeEntry = (file: string, name: string, exec: string) =>
			fsp.writeFile(
				path.join(directory, file),
				`[Desktop Entry]\nName=${name}\nExec=${exec}\n`,
			);
		try {
			await writeEntry("firefox.desktop", "Firefox", "firefox %u");
			await fsp.utimes(directory, 1_000, 1_000);
			const readFile = vi.spyOn(fsp, "readFile");

			const first = await loadDesktopApps([directory]);
			const second = await loadDesktopApps([directory]);
			expect(readFile).toHaveBeenCalledTimes(1);
			expect([...second.keys()]).toEqual([...first.keys()]);

			await writeEntry("spotify.desktop", "Spotify", "spotify %U");
			await fsp.utimes(directory, 2_000, 2_000);
			const third = await loadDesktopApps([directory]);
			expect([...third.keys()].sort()).toEqual(["firefox", "spotify"]);
		} finally {
			await fsp.rm(directory, { recursive: true, force: true });
		}
	});
});

describe("withProcessNames", () => {
	const chrome = {
		name: "Google Chrome",
		binary: "google-chrome-stable",
		icon: null,
	};

	it("finds a browser whose launcher and process are named differently", () => {
		const apps = withProcessNames(new Map([[chrome.binary, chrome]]));

		expect(apps.get("chrome")).toBe(chrome);
	});

	it.each([
		["google-chrome", "google-chrome-stable", "chrome"],
		["microsoft-edge", "microsoft-edge-stable", "msedge"],
		["brave-browser", "brave-browser-stable", "brave"],
	])("names the browser after %s's main launcher, not an installed web app", (webAppLauncher, mainLauncher, processName) => {
		const browser = { name: "Browser", binary: mainLauncher, icon: null };
		const webApp = {
			name: "YouTube Music",
			binary: webAppLauncher,
			icon: null,
		};
		const apps = withProcessNames(
			new Map([
				[webApp.binary, webApp],
				[browser.binary, browser],
			]),
		);

		expect(apps.get(processName)).toBe(browser);
	});

	it("doesn't override an app that really is called that", () => {
		const own = { name: "Chrome Clone", binary: "chrome", icon: null };
		const apps = withProcessNames(
			new Map([
				[chrome.binary, chrome],
				[own.binary, own],
			]),
		);

		expect(apps.get("chrome")).toBe(own);
	});
});
