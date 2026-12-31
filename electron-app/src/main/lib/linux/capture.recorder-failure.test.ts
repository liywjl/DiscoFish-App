// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Capture } from "./capture";

const SERIAL = 1;
const originalPath = process.env.PATH;

function installRecorder(script: string) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pw-record-"));
	fs.writeFileSync(
		path.join(directory, "pw-record"),
		`#!/bin/sh\n${script}\n`,
		{ mode: 0o755 },
	);
	process.env.PATH = `${directory}:${originalPath}`;
}

function capturePlayer() {
	const errors: string[] = [];
	const target = { label: "Player", app: null, boundSerial: SERIAL };
	const capture = new Capture(SERIAL, "app_1", target, ["--raw", "-"], {
		onFrame: () => undefined,
		onError: (message) => errors.push(message),
	});
	return { capture, errors };
}

async function recordUntilExit(capture: Capture) {
	capture.record(SERIAL);
	await vi.waitFor(() => expect(capture.isRecording).toBe(false));
}

afterEach(() => {
	process.env.PATH = originalPath;
});

describe("a Linux capture whose recorder exits", () => {
	it("gives one failed recorder a chance, as PipeWire restarting causes", async () => {
		installRecorder("exit 1");
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);

		expect(errors).toEqual([]);
	});

	it("reports a recorder that fails again", async () => {
		installRecorder("exit 1");
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);
		await recordUntilExit(capture);

		expect(errors).toEqual([expect.stringContaining("Player")]);
	});

	it("reports repeated failures of one capture once", async () => {
		installRecorder("exit 1");
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);
		await recordUntilExit(capture);
		await recordUntilExit(capture);

		expect(errors).toHaveLength(1);
	});

	it("stays quiet when the app stopping playback ends the recorder", async () => {
		installRecorder("exit 0");
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);
		await recordUntilExit(capture);

		expect(errors).toEqual([]);
	});

	it("counts afresh once a recorder has produced audio", async () => {
		installRecorder("printf 'abcd'; sleep 0.1; exit 1");
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);
		await recordUntilExit(capture);

		expect(errors).toEqual([]);
	});

	it("reports a pw-record that cannot be run", async () => {
		process.env.PATH = fs.mkdtempSync(path.join(os.tmpdir(), "no-tools-"));
		const { capture, errors } = capturePlayer();

		await recordUntilExit(capture);

		expect(errors).toEqual([
			expect.stringContaining("Failed to capture Player"),
		]);
	});
});
