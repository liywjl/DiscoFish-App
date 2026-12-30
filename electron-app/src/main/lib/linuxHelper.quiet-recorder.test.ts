// @vitest-environment node
import { spawn } from "node:child_process";
import type { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

vi.mock("node:child_process", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:child_process")>();
	const { EventEmitter } = await import("node:events");
	return {
		...actual,
		spawn: vi.fn(() =>
			Object.assign(new EventEmitter(), {
				stdout: new EventEmitter(),
				stderr: new EventEmitter(),
				kill: () => true,
			}),
		),
	};
});

type Harness = { startCapture(id: number, name: string): Promise<void> };

const stream = {
	serial: 77,
	appName: "Player",
	title: "Song",
	pid: 100,
	binary: "player",
};

function recorderCount() {
	return vi.mocked(spawn).mock.calls.length;
}

function recorderSendsAudio() {
	const recorder = vi.mocked(spawn).mock.results.at(-1)?.value as {
		stdout: EventEmitter;
	};
	recorder.stdout.emit("data", Buffer.alloc(1920));
}

async function startPlaying() {
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: [stream],
	});
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	await (manager as unknown as Harness).startCapture(100, "Player");
	return manager;
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(spawn).mockClear();
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ pid: 100, name: "Player", binary: "player" },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
	// A look may read the installed apps, which would race the fake timers.
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(new Map());
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("starts a new recorder when audio stops but the stream's serial stays", async () => {
	const manager = await startPlaying();
	recorderSendsAudio();

	await vi.advanceTimersByTimeAsync(5000);
	manager.stop();

	expect(recorderCount()).toBe(2);
});

it("tries only once in each silence", async () => {
	const manager = await startPlaying();
	recorderSendsAudio();

	await vi.advanceTimersByTimeAsync(60_000);
	manager.stop();

	expect(recorderCount()).toBe(2);
});

it("leaves alone a recorder that has never received anything", async () => {
	const manager = await startPlaying();

	await vi.advanceTimersByTimeAsync(60_000);
	manager.stop();

	expect(recorderCount()).toBe(1);
});

it("keeps a recorder that goes on receiving audio", async () => {
	const manager = await startPlaying();
	for (let second = 0; second < 30; second++) {
		recorderSendsAudio();
		await vi.advanceTimersByTimeAsync(1000);
	}
	manager.stop();

	expect(recorderCount()).toBe(1);
});
