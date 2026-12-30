// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinuxHelperManager } from "./linuxHelper";

const originalPath = process.env.PATH;

afterEach(() => {
	process.env.PATH = originalPath;
});

describe("the Linux recorder", () => {
	it("is forbidden from falling back to another source when its target ends, on WirePlumber 0.4 and 0.5", async () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pw-record-"));
		const argsFile = path.join(directory, "args");
		fs.writeFileSync(
			path.join(directory, "pw-record"),
			`#!/bin/sh\necho "$@" > "${argsFile}"\n`,
			{ mode: 0o755 },
		);
		process.env.PATH = `${directory}:${originalPath}`;
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const capture = {
			label: "Player",
			child: null,
			serial: null,
			stopping: false,
			frames: { reset: vi.fn(), push: vi.fn() },
		};

		(
			manager as unknown as {
				spawnRecorder(capture: unknown, serial: number): void;
			}
		).spawnRecorder(capture, 77);
		await vi.waitFor(() => expect(fs.existsSync(argsFile)).toBe(true));
		await vi.waitFor(() =>
			expect(fs.readFileSync(argsFile, "utf8")).toContain("--raw"),
		);

		const args = fs.readFileSync(argsFile, "utf8");
		expect(args).toContain("node.dont-fallback = true");
		expect(args).toContain("node.linger = true");
		expect(args).toContain("node.dont-reconnect = true");
	});
});
