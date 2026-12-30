// @vitest-environment node
import { spawn } from "node:child_process";
import type { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FRAME_BYTES } from "./linux-audio-frames";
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

const MUSIC_SERIAL = 10;
const IDLE_SERIAL = 11;

function stream(serial: number): pipewire.AudioTarget {
	return { serial, appName: "Browser", title: "Audio", pid: 100, binary: null };
}

function recordedSerials(): number[] {
	return vi
		.mocked(spawn)
		.mock.calls.map(([, args]) => Number(args?.[args.indexOf("--target") + 1]));
}

function latestRecorderSends(sample: number) {
	const recorder = vi.mocked(spawn).mock.results.at(-1)?.value as {
		stdout: EventEmitter;
	};
	const audio = Buffer.alloc(FRAME_BYTES);
	for (let at = 0; at < FRAME_BYTES; at += 4) audio.writeFloatLE(sample, at);
	recorder.stdout.emit("data", audio);
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(spawn).mockClear();
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ pid: 100, name: "Browser", binary: "browser" },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
	// A look may read the installed apps, which would race the fake timers.
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(new Map());
});

function graphOf(serials: number[]) {
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: serials.map(stream),
	});
}

async function captureBrowser() {
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	await (manager as unknown as Harness).startCapture(100, "Browser");
	return manager;
}

async function playFor(seconds: number) {
	for (let second = 0; second < seconds; second++) {
		latestRecorderSends(0.2);
		await vi.advanceTimersByTimeAsync(1000);
	}
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("stays on a paused player's stream when its recorder is replaced", async () => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await playFor(5);

	// Paused, then moved to an output with another channel count, so its
	// recorder hears nothing until it is replaced.
	await vi.advanceTimersByTimeAsync(10_000);
	manager.stop();

	expect(recordedSerials()).not.toContain(IDLE_SERIAL);
});

it("records the same stream again when a playing stream's recorder falls quiet", async () => {
	graphOf([IDLE_SERIAL, MUSIC_SERIAL]);
	const manager = await captureBrowser();
	await vi.advanceTimersByTimeAsync(4000);
	await playFor(5);

	// Moved to an output with another channel count: its links to the recorder go.
	await vi.advanceTimersByTimeAsync(2500);
	manager.stop();

	expect(recordedSerials()).toEqual([IDLE_SERIAL, MUSIC_SERIAL, MUSIC_SERIAL]);
});
