// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startPwRecord } from "./pw-record";

const originalPath = process.env.PATH;

afterEach(() => {
	process.env.PATH = originalPath;
});

function installRecorder(script: string) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pw-record-"));
	fs.writeFileSync(
		path.join(directory, "pw-record"),
		`#!/bin/sh\n${script}\n`,
		{ mode: 0o755 },
	);
	process.env.PATH = `${directory}:${originalPath}`;
	return directory;
}

function recordStream(serial: number) {
	const events = {
		onAudio: vi.fn(),
		onFailedToStart: vi.fn(),
		onExit: vi.fn(),
	};
	const recorder = startPwRecord({
		serial,
		outputArgs: ["--raw", "-"],
		...events,
	});
	return { recorder, ...events };
}

describe("the Linux recorder", () => {
	it("is forbidden from falling back to another source when its target ends, on WirePlumber 0.4 and 0.5", async () => {
		const directory = installRecorder('echo "$@" > "$(dirname "$0")/args"');

		const { onExit } = recordStream(77);
		await vi.waitFor(() => expect(onExit).toHaveBeenCalledWith(0));

		const args = fs.readFileSync(path.join(directory, "args"), "utf8");
		expect(args).toContain("--target 77");
		expect(args).toContain("--raw");
		expect(args).toContain("node.dont-fallback = true");
		expect(args).toContain("node.linger = true");
		expect(args).toContain("node.dont-reconnect = true");
	});

	it("says nothing more once stopped", async () => {
		installRecorder("printf abcd; exec sleep 30");
		const { recorder, onAudio, onExit } = recordStream(77);
		await vi.waitFor(() => expect(onAudio).toHaveBeenCalled());

		recorder.stop();
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(recorder.hasReceivedAudio).toBe(true);
		expect(onExit).not.toHaveBeenCalled();
	});

	it("survives being stopped before a missing pw-record is noticed", async () => {
		process.env.PATH = fs.mkdtempSync(path.join(os.tmpdir(), "no-tools-"));
		const { recorder, onFailedToStart } = recordStream(77);

		recorder.stop();
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(onFailedToStart).not.toHaveBeenCalled();
	});
});
