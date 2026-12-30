// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

type RecorderState = {
	child: unknown;
	serial: number | null;
	lastSoundAtMs: number;
	hasPlayedSound: boolean;
};
type Harness = {
	startCapture(id: number, name: string): Promise<void>;
	pollCaptures(): Promise<void>;
	spawnRecorder(capture: RecorderState, serial: number): void;
	detachRecorder(capture: RecorderState): void;
	captures: Map<string, RecorderState>;
};

function stream(serial: number): pipewire.AudioTarget {
	return {
		serial,
		appName: "Player",
		title: "Audio",
		pid: serial,
		binary: null,
	};
}

async function captureAppWithStreams(serials: number[]) {
	let nowMs = 1_000_000;
	vi.spyOn(Date, "now").mockImplementation(() => nowMs);
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ pid: 1234, name: "Player", binary: "player" },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
		system: null,
		streams: serials.map(stream),
	});
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	const helper = manager as unknown as Harness;
	const recorded: number[] = [];
	vi.spyOn(helper, "spawnRecorder").mockImplementation((capture, serial) => {
		capture.child = { kill: vi.fn(), removeAllListeners: vi.fn() };
		capture.serial = serial;
		capture.lastSoundAtMs = nowMs;
		capture.hasPlayedSound = false;
		recorded.push(serial);
	});
	await helper.startCapture(1234, "Player");
	const capture = helper.captures.get("window_1234") as RecorderState;
	return {
		manager,
		helper,
		capture,
		recorded,
		advance(ms: number) {
			nowMs += ms;
		},
		soundNow() {
			capture.lastSoundAtMs = nowMs;
		},
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("an app capture with several streams", () => {
	it("moves off a silent stream to one that may be playing", async () => {
		const run = await captureAppWithStreams([10, 11]);

		run.advance(4000);
		await run.helper.pollCaptures();
		run.manager.stop();

		expect(run.recorded).toEqual([10, 11]);
	});

	it("waits longer on a stream that has played, for the next song", async () => {
		const run = await captureAppWithStreams([10, 11]);
		run.soundNow();
		run.capture.hasPlayedSound = true;

		run.advance(10_000);
		await run.helper.pollCaptures();
		const whilePaused = [...run.recorded];
		run.advance(25_000);
		await run.helper.pollCaptures();
		run.manager.stop();

		expect(whilePaused).toEqual([10]);
		expect(run.recorded).toEqual([10, 11]);
	});

	it("stays on a stream that has sound", async () => {
		const run = await captureAppWithStreams([10, 11]);

		run.advance(4000);
		run.soundNow();
		await run.helper.pollCaptures();
		run.manager.stop();

		expect(run.recorded).toEqual([10]);
	});

	it("stays on its only stream through silence", async () => {
		const run = await captureAppWithStreams([10]);

		run.advance(60_000);
		await run.helper.pollCaptures();
		run.manager.stop();

		expect(run.recorded).toEqual([10]);
	});
});
