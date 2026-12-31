// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as pipewire from "./pipewire";
import * as runningApps from "./running-apps";
import {
	createCaptures,
	fakeAudioGraph,
	fakeRunningApps,
	sharedStreamIds,
} from "./testing/captures";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("starting a Linux capture", () => {
	it("does not start a capture stopped while it was starting", async () => {
		const apps = Promise.withResolvers<runningApps.RunningApp[]>();
		vi.spyOn(runningApps, "listRunningApps").mockReturnValue(apps.promise);
		fakeAudioGraph([]);
		const { captures, events } = createCaptures();

		const starting = captures.start(1234, "Player");
		captures.stop("app_1234");
		apps.resolve([{ pid: 1234, name: "Player", binary: "player" }]);
		await expect(starting).rejects.toThrow("stopped before it started");
		const running = sharedStreamIds(events);
		captures.stopAll();

		expect(running).toEqual([]);
	});

	it("honours the last request when started again before the first start ends", async () => {
		const apps = Promise.withResolvers<runningApps.RunningApp[]>();
		vi.spyOn(runningApps, "listRunningApps").mockReturnValue(apps.promise);
		fakeAudioGraph([]);
		const { captures, events } = createCaptures();

		const first = captures.start(1234, "Player");
		captures.stop("app_1234");
		const second = captures.start(1234, "Player");
		apps.resolve([{ pid: 1234, name: "Player", binary: "player" }]);
		await Promise.all([first, second]);
		const running = sharedStreamIds(events);
		captures.stopAll();

		expect(running).toEqual(["app_1234"]);
	});

	it("starts again after a stop that arrived while it looked for audio", async () => {
		fakeRunningApps([{ pid: 1234, name: "Player", binary: "player" }]);
		const graph = Promise.withResolvers<pipewire.AudioGraph>();
		vi.spyOn(pipewire, "dumpAudioGraph").mockReturnValue(graph.promise);
		const { captures, events } = createCaptures();

		const first = captures.start(1234, "Player");
		await vi.waitFor(() =>
			expect(sharedStreamIds(events)).toEqual(["app_1234"]),
		);
		captures.stop("app_1234");
		const second = captures.start(1234, "Player");
		graph.resolve({ system: null, streams: [] });
		await Promise.all([first, second]);
		const running = sharedStreamIds(events);
		captures.stopAll();

		expect(running).toEqual(["app_1234"]);
	});
});
