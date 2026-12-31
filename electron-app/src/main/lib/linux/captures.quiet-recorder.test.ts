// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	audioStream,
	createCaptures,
	type FakeRecorder,
	fakeAudioGraph,
	fakeRecorders,
	fakeRunningApps,
} from "./testing/captures";

let recorders: FakeRecorder[] = [];

function recorderSendsAudio() {
	recorders.at(-1)?.sendAudio(Buffer.alloc(1920));
}

async function startPlaying() {
	fakeAudioGraph([audioStream(77, { pid: 100, binary: "player" })]);
	const { captures } = createCaptures();
	await captures.start(100, "Player");
	return captures;
}

beforeEach(() => {
	vi.useFakeTimers();
	recorders = fakeRecorders();
	fakeRunningApps([{ pid: 100, name: "Player", binary: "player" }]);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("starts a new recorder when audio stops but the stream's serial stays", async () => {
	const captures = await startPlaying();
	recorderSendsAudio();

	await vi.advanceTimersByTimeAsync(5000);
	captures.stopAll();

	expect(recorders).toHaveLength(2);
});

it("tries only once in each silence", async () => {
	const captures = await startPlaying();
	recorderSendsAudio();

	await vi.advanceTimersByTimeAsync(60_000);
	captures.stopAll();

	expect(recorders).toHaveLength(2);
});

it("leaves alone a recorder that has never received anything", async () => {
	const captures = await startPlaying();

	await vi.advanceTimersByTimeAsync(60_000);
	captures.stopAll();

	expect(recorders).toHaveLength(1);
});

it("keeps a recorder that goes on receiving audio", async () => {
	const captures = await startPlaying();
	for (let second = 0; second < 30; second++) {
		recorderSendsAudio();
		await vi.advanceTimersByTimeAsync(1000);
	}
	captures.stopAll();

	expect(recorders).toHaveLength(1);
});
