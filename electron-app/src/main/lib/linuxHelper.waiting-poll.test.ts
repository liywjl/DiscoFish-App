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

async function recordFor(milliseconds: number) {
	const recorder = vi.mocked(spawn).mock.results.at(-1)?.value as {
		stdout: EventEmitter;
	};
	for (let elapsed = 0; elapsed < milliseconds; elapsed += 100) {
		recorder.stdout.emit("data", Buffer.alloc(1920));
		await vi.advanceTimersByTimeAsync(100);
	}
}

async function captureWhilePlaying() {
	const graph = vi.spyOn(pipewire, "dumpAudioGraph");
	graph.mockResolvedValue({ system: null, streams: [stream] });
	const manager = new LinuxHelperManager({
		serverPort: 1,
		controlToken: "token",
	});
	await (manager as unknown as Harness).startCapture(100, "Player");
	await recordFor(40_000);
	return { manager, graph };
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
	const { manager, graph } = await captureWhilePlaying();
	graph.mockResolvedValue({ system: null, streams: [] });
	await vi.advanceTimersByTimeAsync(1500);

	const dumps = await dumpsDuring(graph, 3000);
	manager.stop();

	expect(dumps).toBeGreaterThanOrEqual(10);
});

it("looks often as soon as audio stops, before any look sees the stream go", async () => {
	const { manager, graph } = await captureWhilePlaying();

	const dumps = await dumpsDuring(graph, 3000);
	manager.stop();

	expect(dumps).toBeGreaterThanOrEqual(10);
});

it("settles down when the app stays quiet", async () => {
	const { manager, graph } = await captureWhilePlaying();
	graph.mockResolvedValue({ system: null, streams: [] });
	await vi.advanceTimersByTimeAsync(60_000);

	const dumps = await dumpsDuring(graph, 3000);
	manager.stop();

	expect(dumps).toBeLessThanOrEqual(2);
});

it("doesn't look more often while the app is playing", async () => {
	const { manager, graph } = await captureWhilePlaying();

	graph.mockClear();
	await recordFor(3000);
	const dumps = graph.mock.calls.length;
	manager.stop();

	expect(dumps).toBeLessThanOrEqual(2);
});
