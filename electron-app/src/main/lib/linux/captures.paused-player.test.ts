// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	audioAt,
	audioStream,
	createCaptures,
	type FakeRecorder,
	fakeAudioGraph,
	fakeRecorders,
	fakeRunningApps,
	serialsOf,
} from "./testing/captures";

const MUSIC_SERIAL = 10;
const IDLE_SERIAL = 11;

let recorders: FakeRecorder[] = [];

beforeEach(() => {
	vi.useFakeTimers();
	recorders = fakeRecorders();
	fakeRunningApps([{ pid: 100, name: "Browser", binary: "browser" }]);
});

async function captureBrowser(serials: number[]) {
	fakeAudioGraph(
		serials.map((serial) =>
			audioStream(serial, { appName: "Browser", pid: 100 }),
		),
	);
	const { captures } = createCaptures();
	await captures.start(100, "Browser");
	return captures;
}

async function playFor(seconds: number) {
	for (let second = 0; second < seconds; second++) {
		recorders.at(-1)?.sendAudio(audioAt(0.2));
		await vi.advanceTimersByTimeAsync(1000);
	}
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("stays on a paused player's stream when its recorder is replaced", async () => {
	const captures = await captureBrowser([MUSIC_SERIAL, IDLE_SERIAL]);
	await playFor(5);

	// Paused, then moved to an output with another channel count, so its
	// recorder hears nothing until it is replaced.
	await vi.advanceTimersByTimeAsync(10_000);
	captures.stopAll();

	expect(serialsOf(recorders)).not.toContain(IDLE_SERIAL);
});

it("records the same stream again when a playing stream's recorder falls quiet", async () => {
	const captures = await captureBrowser([IDLE_SERIAL, MUSIC_SERIAL]);
	await vi.advanceTimersByTimeAsync(4000);
	await playFor(5);

	// Moved to an output with another channel count: its links to the recorder go.
	await vi.advanceTimersByTimeAsync(2500);
	captures.stopAll();

	expect(serialsOf(recorders)).toEqual([
		IDLE_SERIAL,
		MUSIC_SERIAL,
		MUSIC_SERIAL,
	]);
});
