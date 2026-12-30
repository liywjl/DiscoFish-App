// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { encodeStreamId, LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

afterEach(() => {
	vi.restoreAllMocks();
});

type RecorderState = { label: string; child: unknown; serial: number | null };

interface CaptureHarness {
	startCapture(id: number, name: string): Promise<void>;
	spawnRecorder(capture: RecorderState, serial: number): void;
}

function playerStream(serial: number, pid: number): pipewire.AudioTarget {
	return { serial, appName: "Player", title: "Audio", pid, binary: "player" };
}

it("doesn't record a stream the user chose separately a second time through its app's row", async () => {
	// Two windows of one player: the user adds the first window's stream, then
	// the app's row for the rest. Recording the chosen stream again would mix it
	// with itself a few milliseconds apart and leave the other window unheard.
	const firstWindow = playerStream(40, 100);
	const secondWindow = playerStream(186, 200);
	const graph = { system: null, streams: [firstWindow, secondWindow] };
	vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue(graph);
	vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue(graph.streams);
	vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
		{ name: "Player", binary: "player", pid: 100 },
	]);
	vi.spyOn(linuxApps, "loadAncestry").mockResolvedValue(() => false);
	const helper = new LinuxHelperManager({
		serverPort: 3456,
		controlToken: "test",
	});
	const harness = helper as unknown as CaptureHarness;
	const recorded = new Map<string, number>();
	vi.spyOn(harness, "spawnRecorder").mockImplementation((state, serial) => {
		state.child = Object.assign(new EventEmitter(), { kill: vi.fn() });
		state.serial = serial;
		recorded.set(state.label, serial);
	});

	try {
		await harness.startCapture(encodeStreamId(firstWindow.serial), "Player");
		await harness.startCapture(100, "Player");

		expect(recorded.get("Player - Application stream")).toBe(
			secondWindow.serial,
		);
	} finally {
		helper.stop();
	}
});
