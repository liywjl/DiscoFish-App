// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadDesktopApps } from "./installed-apps";

describe("which desktop entry names an app", () => {
	function desktopDirectoryWith(files: Record<string, string>) {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-apps-"));
		for (const [name, exec] of Object.entries(files)) {
			const entryName = name.replace(".desktop", "");
			fs.writeFileSync(
				path.join(directory, name),
				`[Desktop Entry]\nType=Application\nName=${entryName}\nExec=${exec}\n`,
			);
		}
		return directory;
	}

	it("names an app after its own launcher, not a shortcut through it", async () => {
		const directory = desktopDirectoryWith({
			"A Game.desktop": "steam steam://rungameid/620",
			"Steam.desktop": "/usr/bin/steam %U",
		});

		const apps = await loadDesktopApps([directory]);

		expect(apps.get("steam")?.name).toBe("Steam");
	});

	it("names a browser after itself, not a web app it opens", async () => {
		const directory = desktopDirectoryWith({
			"A Web App.desktop":
				"/usr/bin/chromium --app-id=abc --profile-directory=Default",
			"Browser.desktop": "/usr/bin/chromium %U",
		});

		const apps = await loadDesktopApps([directory]);

		expect(apps.get("chromium")?.name).toBe("Browser");
	});

	it("keeps the user's own entry over a system one", async () => {
		const user = desktopDirectoryWith({ "Mine.desktop": "/usr/bin/player %U" });
		const system = desktopDirectoryWith({
			"System.desktop": "/usr/bin/player %U",
		});

		const apps = await loadDesktopApps([user, system]);

		expect(apps.get("player")?.name).toBe("Mine");
	});
});
