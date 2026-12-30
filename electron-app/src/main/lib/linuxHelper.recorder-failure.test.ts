// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinuxHelperManager } from "./linuxHelper";

type HelperInternals = {
	spawnRecorder(capture: unknown, serial: number): void;
};

const originalPath = process.env.PATH;

function installRecorder(script: string) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fake-pw-record-"));
	fs.writeFileSync(
		path.join(directory, "pw-record"),
		`#!/bin/sh\n${script}\n`,
		{
			mode: 0o755,
		},
	);
	process.env.PATH = `${directory}:${originalPath}`;
}

function recorderCapture() {
	return {
		label: "Player",
		child: null,
		serial: null,
		stopping: false,
		frames: { reset: vi.fn(), push: vi.fn() },
	};
}

function startRecorder(errors: string[]) {
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	manager.on("error", (message) => errors.push(message));
	const capture = recorderCapture();
	(manager as unknown as HelperInternals).spawnRecorder(capture, 1);
	return { manager, capture };
}

afterEach(() => {
	process.env.PATH = originalPath;
});

function respawn(manager: LinuxHelperManager, capture: unknown) {
	(manager as unknown as HelperInternals).spawnRecorder(capture, 1);
}

async function failTwice(errors: string[]) {
	const { manager, capture } = startRecorder(errors);
	await vi.waitFor(() => expect(capture.child).toBeNull());
	respawn(manager, capture);
	return { manager, capture };
}

describe("LinuxHelperManager recorder exits", () => {
	it("gives one failed recorder a chance, as PipeWire restarting causes", async () => {
		installRecorder("exit 1");
		const errors: string[] = [];
		const { capture } = startRecorder(errors);

		await vi.waitFor(() => expect(capture.child).toBeNull());

		expect(errors).toEqual([]);
	});

	it("reports a recorder that fails again", async () => {
		installRecorder("exit 1");
		const errors: string[] = [];
		await failTwice(errors);

		await vi.waitFor(() => expect(errors).toHaveLength(1));
		expect(errors[0]).toContain("Player");
	});

	it("reports repeated failures of one capture once", async () => {
		installRecorder("exit 1");
		const errors: string[] = [];
		const { manager, capture } = await failTwice(errors);
		await vi.waitFor(() => expect(errors).toHaveLength(1));

		respawn(manager, capture);
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(errors).toHaveLength(1);
	});

	it("stays quiet when the app stopping playback ends the recorder", async () => {
		installRecorder("exit 0");
		const errors: string[] = [];
		const { manager, capture } = startRecorder(errors);
		await vi.waitFor(() => expect(capture.child).toBeNull());

		respawn(manager, capture);
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(errors).toEqual([]);
	});

	it("counts afresh once a recorder has produced audio", async () => {
		installRecorder("printf 'abcd'; sleep 0.1; exit 1");
		const errors: string[] = [];
		const { manager, capture } = startRecorder(errors);
		await vi.waitFor(() => expect(capture.child).toBeNull());

		respawn(manager, capture);
		await new Promise((resolve) => setTimeout(resolve, 200));

		expect(errors).toEqual([]);
		expect(manager).toBeDefined();
	});
});
