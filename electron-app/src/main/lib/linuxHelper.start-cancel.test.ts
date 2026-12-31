// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as linuxApps from "./linuxApps";
import { LinuxHelperManager } from "./linuxHelper";
import * as pipewire from "./pipewire";

type HelperInternals = {
	captures: Map<string, unknown>;
	startCapture(id: number, name: string): Promise<void>;
	stopRequestedCapture(streamId: string): void;
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("LinuxHelperManager capture startup", () => {
	it("does not start a capture stopped while it was starting", async () => {
		const apps = Promise.withResolvers<linuxApps.RunningApp[]>();
		vi.spyOn(linuxApps, "listRunningApps").mockReturnValue(apps.promise);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as HelperInternals;

		const starting = helper.startCapture(1234, "Player");
		helper.stopRequestedCapture("window_1234");
		apps.resolve([{ pid: 1234, name: "Player", binary: "player" }]);
		await expect(starting).rejects.toThrow("stopped before it started");
		const running = [...helper.captures.keys()];
		manager.stop();

		expect(running).toEqual([]);
	});

	it("honours the last request when started again before the first start ends", async () => {
		const apps = Promise.withResolvers<linuxApps.RunningApp[]>();
		vi.spyOn(linuxApps, "listRunningApps").mockReturnValue(apps.promise);
		vi.spyOn(pipewire, "dumpAudioGraph").mockResolvedValue({
			system: null,
			streams: [],
		});
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as HelperInternals;

		const first = helper.startCapture(1234, "Player");
		helper.stopRequestedCapture("window_1234");
		const second = helper.startCapture(1234, "Player");
		apps.resolve([{ pid: 1234, name: "Player", binary: "player" }]);
		await Promise.all([first, second]);
		const running = [...helper.captures.keys()];
		manager.stop();

		expect(running).toEqual(["window_1234"]);
	});

	it("starts again after a stop that arrived while it looked for audio", async () => {
		vi.spyOn(linuxApps, "listRunningApps").mockResolvedValue([
			{ pid: 1234, name: "Player", binary: "player" },
		]);
		const graph = Promise.withResolvers<pipewire.AudioGraph>();
		vi.spyOn(pipewire, "dumpAudioGraph").mockReturnValue(graph.promise);
		const manager = new LinuxHelperManager({
			serverPort: 1,
			controlToken: "token",
		});
		const helper = manager as unknown as HelperInternals;

		const first = helper.startCapture(1234, "Player");
		await vi.waitFor(() =>
			expect(helper.captures.has("window_1234")).toBe(true),
		);
		helper.stopRequestedCapture("window_1234");
		const second = helper.startCapture(1234, "Player");
		graph.resolve({ system: null, streams: [] });
		await Promise.all([first, second]);
		const running = [...helper.captures.keys()];
		manager.stop();

		expect(running).toEqual(["window_1234"]);
	});
});
