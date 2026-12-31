// @vitest-environment node
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { listRunningApps } from "./running-apps";

const running: ChildProcess[] = [];

afterEach(() => {
	for (const child of running.splice(0)) child.kill("SIGKILL");
	vi.unstubAllEnvs();
});

function homeWithApp(name: string, binary: string) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-script-"));
	const applications = path.join(home, ".local/share/applications");
	fs.mkdirSync(applications, { recursive: true });
	fs.writeFileSync(
		path.join(applications, `${binary}.desktop`),
		`[Desktop Entry]\nType=Application\nName=${name}\nExec=${binary} %U\n`,
	);
	vi.stubEnv("HOME", home);
	return home;
}

async function startScript(file: string) {
	fs.writeFileSync(file, "#!/bin/bash\nread\n", { mode: 0o755 });
	const child = spawn(file, [], { stdio: ["pipe", "ignore", "ignore"] });
	running.push(child);
	await new Promise((resolve) => child.once("spawn", resolve));
	await new Promise((resolve) => setTimeout(resolve, 100));
	return child;
}

// The exe is the interpreter, and /proc's comm is cut to 15 characters.
it.runIf(process.platform === "linux")(
	"lists a script-launched app whose name is over 15 characters",
	async () => {
		const binary = "long-script-music-player";
		const home = homeWithApp("Long Player", binary);
		const script = await startScript(path.join(home, binary));

		const apps = await listRunningApps();

		const app = apps.find(({ pid }) => pid === script.pid);
		expect(app?.name).toBe("Long Player");
		expect(app?.binary).toBe(binary);
	},
);

it.runIf(process.platform === "linux")(
	"doesn't match a different program sharing only the first letters",
	async () => {
		const home = homeWithApp("Long Player", "long-script-music-player");
		const script = await startScript(path.join(home, "long-script-other"));

		const apps = await listRunningApps();

		expect(apps.some(({ pid }) => pid === script.pid)).toBe(false);
	},
);

it.runIf(process.platform === "linux")(
	"doesn't take a helper for the app whose name starts its own",
	async () => {
		const binary = "long-script-music-player";
		const home = homeWithApp("Long Player", binary);
		const helper = await startScript(
			path.join(home, `${binary}-search-provider`),
		);

		const apps = await listRunningApps();

		expect(apps.some(({ pid }) => pid === helper.pid)).toBe(false);
	},
);
