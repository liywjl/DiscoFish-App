// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAppVersion } from "./app-version";

const directories: string[] = [];
afterEach(() => {
	vi.unstubAllEnvs();
	for (const directory of directories.splice(0)) {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

describe("desktop app version", () => {
	it.each([
		".vite/main",
		"dist/main/main/lib/server",
	])("uses the desktop manifest from %s instead of the invoking package", (relative) => {
		vi.stubEnv("APP_VERSION", "");
		vi.stubEnv("ELECTRON_APP_VERSION", "");
		vi.stubEnv("npm_package_version", "0.1.0");
		const directory = fs.mkdtempSync(
			path.join(os.tmpdir(), "discofish-version-"),
		);
		directories.push(directory);
		const server = path.join(directory, "desktop", relative);
		fs.mkdirSync(server, { recursive: true });
		fs.writeFileSync(
			path.join(directory, "package.json"),
			JSON.stringify({ name: "discofish", version: "0.1.0" }),
		);
		fs.writeFileSync(
			path.join(directory, "desktop/package.json"),
			JSON.stringify({ name: "discofish-desktop", version: "1.0.7-rc.1" }),
		);
		expect(resolveAppVersion(server)).toBe("1.0.7-rc.1");
	});
	it("retains explicit version overrides", () => {
		vi.stubEnv("APP_VERSION", "1.0.8-test");
		expect(resolveAppVersion()).toBe("1.0.8-test");
	});
});
