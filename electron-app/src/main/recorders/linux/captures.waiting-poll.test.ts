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

beforeEach(() => {
	vi.useFakeTimers();
	recorders = fakeRecorders();
	fakeRunningApps([{ pid: 100, name: "Player", binary: "player" }]);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

async function recordFor(milliseconds: number) {
	const recorder = recorders.at(-1);
	for (let elapsed = 0; elapsed < milliseconds; elapsed += 100) {
		recorder?.sendAudio(Buffer.alloc(1920));
		await vi.advanceTimersByTimeAsync(100);
	}
}

async function captureWhilePlaying() {
	const graph = fakeAudioGraph([
		audioStream(77, { pid: 100, binary: "player" }),
	]);
	const { captures } = createCaptures();
	await captures.start(100, "Player");
	await recordFor(40_000);
	return { captures, graph };
}

async function dumpsDuring(
	graph: ReturnType<typeof vi.spyOn>,
	milliseconds: number,
) {
	graph.mockClear();
	await vi.advanceTimersByTimeAsync(milliseconds);
	return graph.mock.calls.length;
}

// A player that closes its stream between tracks comes back on a new one, and
// everything it plays before the next look is lost.
it("looks for the stream often just after an app stops playing", async () => {
	const { captures, graph } = await captureWhilePlaying();
	graph.mockResolvedValue({ system: null, streams: [] });
	await vi.advanceTimersByTimeAsync(1500);

	const dumps = await dumpsDuring(graph, 3000);
	captures.stopAll();

	expect(dumps).toBeGreaterThanOrEqual(10);
});

it("looks often as soon as audio stops, before any look sees the stream go", async () => {
	const { captures, graph } = await captureWhilePlaying();

	const dumps = await dumpsDuring(graph, 3000);
	captures.stopAll();

	expect(dumps).toBeGreaterThanOrEqual(10);
});

it("settles down when the app stays quiet", async () => {
	const { captures, graph } = await captureWhilePlaying();
	graph.mockResolvedValue({ system: null, streams: [] });
	await vi.advanceTimersByTimeAsync(60_000);

	const dumps = await dumpsDuring(graph, 3000);
	captures.stopAll();

	expect(dumps).toBeLessThanOrEqual(2);
});

it("doesn't look more often while the app is playing", async () => {
	const { captures, graph } = await captureWhilePlaying();

	graph.mockClear();
	await recordFor(3000);
	const dumps = graph.mock.calls.length;
	captures.stopAll();

	expect(dumps).toBeLessThanOrEqual(2);
});
