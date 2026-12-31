// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findIconFile } from "./app-icons";
import { loadDesktopApps } from "./installed-apps";

function temporaryDirectory() {
	return fs.mkdtempSync(path.join(os.tmpdir(), "discofish-xdg-"));
}

function writeDesktopEntry(directory: string, name: string) {
	fs.mkdirSync(directory, { recursive: true });
	fs.writeFileSync(
		path.join(directory, "player.desktop"),
		`[Desktop Entry]\nType=Application\nName=${name}\nExec=precedence-player\n`,
	);
}

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("XDG base directories", () => {
	it("lists apps installed under XDG_DATA_HOME", async () => {
		const dataHome = temporaryDirectory();
		const applications = path.join(dataHome, "applications");
		fs.mkdirSync(applications);
		fs.writeFileSync(
			path.join(applications, "player.desktop"),
			"[Desktop Entry]\nType=Application\nName=Player\nExec=xdg-home-player\n",
		);
		vi.stubEnv("XDG_DATA_HOME", dataHome);

		const apps = await loadDesktopApps();

		expect(apps.get("xdg-home-player")?.name).toBe("Player");
	});

	it("lets the user's own desktop entry beat one in XDG_DATA_DIRS", async () => {
		const home = temporaryDirectory();
		const system = temporaryDirectory();
		writeDesktopEntry(path.join(system, "applications"), "System Player");
		writeDesktopEntry(
			path.join(home, ".local/share/applications"),
			"My Player",
		);
		vi.stubEnv("HOME", home);
		vi.stubEnv("XDG_DATA_HOME", "");
		vi.stubEnv("XDG_DATA_DIRS", system);

		const apps = await loadDesktopApps();

		expect(apps.get("precedence-player")?.name).toBe("My Player");
	});

	it("lets the user's own icon beat one in XDG_DATA_DIRS", async () => {
		const home = temporaryDirectory();
		const system = temporaryDirectory();
		const iconIn = (root: string) =>
			path.join(root, "icons/hicolor/64x64/apps/precedence-icon.png");
		const userIcon = iconIn(path.join(home, ".local/share"));
		for (const icon of [userIcon, iconIn(system)]) {
			fs.mkdirSync(path.dirname(icon), { recursive: true });
			fs.writeFileSync(icon, "png");
		}
		vi.stubEnv("HOME", home);
		vi.stubEnv("XDG_DATA_HOME", "");
		vi.stubEnv("XDG_DATA_DIRS", system);

		await expect(findIconFile("precedence-icon")).resolves.toBe(userIcon);
	});

	it("ignores relative entries, as the XDG spec requires", async () => {
		const workingDirectory = temporaryDirectory();
		writeDesktopEntry(
			path.join(workingDirectory, "relative/applications"),
			"Relative Player",
		);
		const originalDirectory = process.cwd();
		process.chdir(workingDirectory);
		vi.stubEnv("XDG_DATA_HOME", "relative");
		vi.stubEnv("XDG_DATA_DIRS", "relative");

		const apps = await loadDesktopApps().finally(() =>
			process.chdir(originalDirectory),
		);

		expect(apps.get("precedence-player")?.name).not.toBe("Relative Player");
	});

	it.each([
		"XDG_DATA_HOME",
		"XDG_DATA_DIRS",
	])("finds icons under %s", async (variable) => {
		const data = temporaryDirectory();
		const icons = path.join(data, "icons/hicolor/64x64/apps");
		fs.mkdirSync(icons, { recursive: true });
		const icon = path.join(icons, "xdg-only-icon.png");
		fs.writeFileSync(icon, "png");
		vi.stubEnv(variable, data);

		await expect(findIconFile("xdg-only-icon")).resolves.toBe(icon);
	});
});
