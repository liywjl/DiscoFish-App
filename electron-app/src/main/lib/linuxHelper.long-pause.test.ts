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
const OTHER_IDLE_SERIAL = 12;
const NEXT_TRACK_SERIAL = 13;
const STEP_MS = 100;

let liveSerials: number[] = [];
let pausedSerials = new Set<number>();
let soundingSerials = new Set<number>();

function graphOf(serials: number[]) {
	liveSerials = serials;
	vi.spyOn(pipewire, "dumpAudioGraph").mockImplementation(async () => ({
		system: null,
		streams: liveSerials.map((serial) => ({
			serial,
			appName: "Browser",
			title: "Audio",
			pid: 100,
			binary: null,
			paused: pausedSerials.has(serial),
		})),
	}));
}

function recordedSerials(): number[] {
	return vi
		.mocked(spawn)
		.mock.calls.map(([, args]) => Number(args?.[args.indexOf("--target") + 1]));
}

function currentSerial() {
	return recordedSerials().at(-1);
}

// The latest recorder hears its stream: a tone if it is playing, silence if it
// is running quietly, and nothing at all if it is paused or has closed.
function recorderHearsItsStream() {
	const serial = currentSerial();
	if (serial === undefined || !liveSerials.includes(serial)) return;
	if (pausedSerials.has(serial)) return;
	const recorder = vi.mocked(spawn).mock.results.at(-1)?.value as {
		stdout: EventEmitter;
	};
	const sample = soundingSerials.has(serial) ? 0.2 : 0;
	const audio = Buffer.alloc(FRAME_BYTES);
	for (let at = 0; at < FRAME_BYTES; at += 4) audio.writeFloatLE(sample, at);
	recorder.stdout.emit("data", audio);
}

async function runFor(ms: number, until?: () => boolean) {
	for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
		recorderHearsItsStream();
		await vi.advanceTimersByTimeAsync(STEP_MS);
		if (until?.()) return elapsed + STEP_MS;
	}
	return ms;
}

async function captureBrowser() {
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	await (manager as unknown as Harness).startCapture(100, "Browser");
	return manager;
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(spawn).mockClear();
	pausedSerials = new Set();
	soundingSerials = new Set([MUSIC_SERIAL]);
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ pid: 100, name: "Browser", binary: "browser" },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
	vi.spyOn(linuxApps, "loadDesktopApps").mockResolvedValue(new Map());
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("goes back to a long-paused player's stream as soon as it plays again", async () => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	// Paused for over 30s: the capture tries the browser's idle stream.
	pausedSerials.add(MUSIC_SERIAL);
	await runFor(60_000, () => currentSerial() === IDLE_SERIAL);
	expect(currentSerial()).toBe(IDLE_SERIAL);

	// Played again straight away.
	pausedSerials.delete(MUSIC_SERIAL);
	const msUntilBack = await runFor(
		10_000,
		() => currentSerial() === MUSIC_SERIAL,
	);
	manager.stop();

	expect(msUntilBack).toBeLessThanOrEqual(1600);
});

it("still finds sound on an idle stream that starts playing while the player is paused", async () => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	pausedSerials.add(MUSIC_SERIAL);
	soundingSerials = new Set([IDLE_SERIAL]);
	await runFor(60_000);
	manager.stop();

	expect(currentSerial()).toBe(IDLE_SERIAL);
});

it("still tries every other stream of an app whose quiet stream keeps running", async () => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL, OTHER_IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	soundingSerials = new Set();
	await runFor(60_000);
	manager.stop();

	expect(recordedSerials()).toContain(OTHER_IDLE_SERIAL);
});

it.each([
	100, 1000,
])("records a player's next track as soon as it opens a new stream for it, %ims after closing the last", async (reopenMs) => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	liveSerials = [IDLE_SERIAL];
	soundingSerials = new Set([NEXT_TRACK_SERIAL]);
	await runFor(reopenMs);

	liveSerials = [IDLE_SERIAL, NEXT_TRACK_SERIAL];
	const msUntilRecorded = await runFor(
		10_000,
		() => currentSerial() === NEXT_TRACK_SERIAL,
	);
	manager.stop();

	expect(msUntilRecorded).toBeLessThanOrEqual(1600);
});

it("stays on the music when the app opens another stream while it plays", async () => {
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	liveSerials = [MUSIC_SERIAL, IDLE_SERIAL, OTHER_IDLE_SERIAL];
	await runFor(10_000);
	manager.stop();

	expect(recordedSerials()).not.toContain(OTHER_IDLE_SERIAL);
});

it("keeps a long-paused app out of its channel while it looks for sound on the app's other streams", async () => {
	const sent = vi.spyOn(
		LinuxHelperManager.prototype as unknown as {
			sendFrame(frame: Buffer): void;
		},
		"sendFrame",
	);
	graphOf([MUSIC_SERIAL, IDLE_SERIAL]);
	const manager = await captureBrowser();
	await runFor(5000);

	pausedSerials.add(MUSIC_SERIAL);
	const secondsSending: boolean[] = [];
	for (let second = 0; second < 90; second++) {
		sent.mockClear();
		await runFor(1000);
		secondsSending.push(sent.mock.calls.length > 0);
	}
	manager.stop();

	// The capture tried the idle stream: a mix would hear the paused app come
	// back as silence, and the other inputs drop in level, every few seconds.
	expect(recordedSerials()).toContain(IDLE_SERIAL);
	const pattern = secondsSending
		.map((isSending) => (isSending ? "#" : "."))
		.join("");
	expect(pattern).toBe(".".repeat(90));
});
