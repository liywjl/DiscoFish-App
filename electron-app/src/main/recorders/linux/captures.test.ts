// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeStreamId, SYSTEM_AUDIO_ID } from "./input-ids";
import * as pipewire from "./pipewire";
import {
	audioStream,
	createCaptures,
	fakeRecorders,
	serialsOf,
	sharedStreamIds,
} from "./testing/captures";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("Linux captures", () => {
	it("serves every capture from one pw-dump and skips looks while it runs", async () => {
		const graph = Promise.withResolvers<pipewire.AudioGraph>();
		const dumpGraph = vi
			.spyOn(pipewire, "dumpAudioGraph")
			.mockReturnValue(graph.promise);
		vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue([audioStream(123)]);
		const recorders = fakeRecorders();
		const { captures, events } = createCaptures();

		const systemStart = captures.start(SYSTEM_AUDIO_ID, "System");
		const streamStart = captures.start(encodeStreamId(123), "Player");
		await vi.waitFor(() => expect(sharedStreamIds(events)).toHaveLength(2));
		void captures.lookForStreams();
		graph.resolve({ system: audioStream(77), streams: [audioStream(123)] });
		await Promise.all([systemStart, streamStart]);
		captures.stopAll();

		expect(dumpGraph).toHaveBeenCalledTimes(1);
		expect(serialsOf(recorders)).toEqual([77, 123]);
	});

	it("ends a stream capture once its stream has gone", async () => {
		const dumpGraph = vi
			.spyOn(pipewire, "dumpAudioGraph")
			.mockResolvedValue({ system: null, streams: [audioStream(123)] });
		vi.spyOn(pipewire, "dumpAppStreams").mockResolvedValue([audioStream(123)]);
		fakeRecorders();
		const { captures, events } = createCaptures();
		await captures.start(encodeStreamId(123), "Player");

		dumpGraph.mockResolvedValue({ system: null, streams: [] });
		await captures.lookForStreams();

		expect(sharedStreamIds(events)).toEqual([]);
	});

	it("does not leave a timer when stopped while looking for streams", async () => {
		vi.useFakeTimers();
		const graph = Promise.withResolvers<pipewire.AudioGraph>();
		const dumpGraph = vi
			.spyOn(pipewire, "dumpAudioGraph")
			.mockReturnValue(graph.promise);
		const recorders = fakeRecorders();
		const { captures, events } = createCaptures();
		const starting = captures.start(SYSTEM_AUDIO_ID, "System Audio");
		await vi.waitFor(() => expect(dumpGraph).toHaveBeenCalled());

		captures.stopAll();
		graph.resolve({ system: audioStream(77), streams: [] });
		await starting;

		expect(sharedStreamIds(events)).toEqual([]);
		expect(recorders).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("does not register a capture found after stopping", async () => {
		vi.useFakeTimers();
		const streams = Promise.withResolvers<pipewire.AudioTarget[]>();
		vi.spyOn(pipewire, "dumpAppStreams").mockReturnValue(streams.promise);
		const { captures, events } = createCaptures();
		const starting = captures.start(encodeStreamId(123), "Test app");

		captures.stopAll();
		streams.resolve([audioStream(123)]);

		await expect(starting).rejects.toThrow("stopped before it started");
		expect(events).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});
});
