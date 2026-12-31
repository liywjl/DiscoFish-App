// @vitest-environment node
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { listRunningApps } from "./running-apps";

let running: ChildProcess | null = null;

afterEach(() => {
	running?.kill();
	vi.unstubAllEnvs();
});

// Names over 15 characters can't be recovered from /proc's truncated comm.
it.runIf(process.platform === "linux")(
	"still lists an app whose binary was replaced while it runs",
	async () => {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-replaced-"));
		const applications = path.join(home, ".local/share/applications");
		fs.mkdirSync(applications, { recursive: true });
		const binaryName = "long-name-music-player";
		fs.writeFileSync(
			path.join(applications, "player.desktop"),
			`[Desktop Entry]\nType=Application\nName=Player\nExec=${binaryName} %U\n`,
		);
		const binary = path.join(home, binaryName);
		fs.copyFileSync("/bin/bash", binary);
		fs.chmodSync(binary, 0o755);
		vi.stubEnv("HOME", home);
		running = spawn(binary, ["-c", "read"], {
			stdio: ["pipe", "ignore", "ignore"],
		});
		await new Promise((resolve) => running?.once("spawn", resolve));
		fs.rmSync(binary);

		const apps = await listRunningApps();

		expect(apps.find((app) => app.pid === running?.pid)?.name).toBe("Player");
	},
);
