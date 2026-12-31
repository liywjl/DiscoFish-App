// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { loadDesktopApps } from "./installed-apps";

afterEach(() => {
	vi.unstubAllEnvs();
});

function directoryWith(exec: string, name = "Tool") {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-exec-"));
	fs.writeFileSync(
		path.join(directory, "tool.desktop"),
		`[Desktop Entry]\nType=Application\nName=${name}\nExec=${exec}\n`,
	);
	return directory;
}

// Any process of that interpreter would otherwise show as this app, and picking
// it would capture streams from unrelated programs.
it.each([
	["/usr/bin/env node /opt/mytool/index.js", "node"],
	["python3 /opt/mytool/main.py", "python3"],
	["/usr/bin/python3.14", "python3.14"],
	["bash /opt/mytool/run.sh", "bash"],
	["java -jar /opt/mytool/app.jar", "java"],
])("doesn't take %s for the app itself", async (exec, interpreter) => {
	const apps = await loadDesktopApps([directoryWith(exec)]);

	expect(apps.has(interpreter)).toBe(false);
});

// A game shortcut Heroic adds runs xdg-open, which on sway or Hyprland stays
// running as the parent of whatever it opened, so the game's row would capture
// a player a chat app opened instead.
it.each([
	["xdg-open heroic://launch?appName=Iris&runner=legendary", "xdg-open"],
	["gio open https://example.com", "gio"],
])("doesn't take %s for the app itself", async (exec, opener) => {
	const apps = await loadDesktopApps([directoryWith(exec)]);

	expect(apps.has(opener)).toBe(false);
});

it("still lists an ordinary program", async () => {
	const apps = await loadDesktopApps([directoryWith("/usr/bin/nodepad %U")]);

	expect(apps.get("nodepad")?.name).toBe("Tool");
});
