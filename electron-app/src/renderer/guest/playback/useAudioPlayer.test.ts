import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import { FakeAudioContext, FakeAudioElement } from "../../testing/fake-audio";
import { useAudioPlayer } from "./useAudioPlayer";

type MediaSessionHandler = (() => void) | null;

interface FakeAudioOptions {
	state?: AudioContextState;
	resume?: () => Promise<void>;
}

const CLOCK_ESTIMATE = {
	serverOffsetMs: 0,
	rttMs: 1,
	clientMidpointMs: 1000,
};

const FRAMES_PER_SECOND = 48000;

function timelinePacket(firstFrameIndex: number, frameCount: number) {
	const timeline: TimelineAudioMetadata = {
		timelineKind: "channel",
		timelineId: "tone",
		firstFrameIndex,
		frameCount,
		sampleRate: FRAMES_PER_SECOND,
		channels: 2,
		serverTimeMs: 1000,
	};
	return { data: new Float32Array(frameCount * 2).buffer, timeline };
}

function installFakeAudio({
	state = "running",
	resume = () => Promise.resolve(),
}: FakeAudioOptions = {}) {
	const ctx = new FakeAudioContext();
	ctx.state = state;
	ctx.resume.mockImplementation(resume);
	const audioElement = new FakeAudioElement();
	const mediaSessionHandlers = new Map<string, MediaSessionHandler>();
	let nowMs = 1000;
	vi.stubGlobal(
		"AudioContext",
		vi.fn(function AudioContextMock() {
			return ctx;
		}),
	);
	vi.stubGlobal(
		"Audio",
		vi.fn(function AudioMock() {
			return audioElement;
		}),
	);
	vi.stubGlobal(
		"MediaMetadata",
		vi.fn(function MediaMetadataMock() {
			return {};
		}),
	);
	Object.defineProperty(navigator, "mediaSession", {
		configurable: true,
		value: {
			metadata: null,
			setActionHandler: (action: string, handler: MediaSessionHandler) =>
				mediaSessionHandlers.set(action, handler),
		},
	});
	vi.spyOn(performance, "now").mockImplementation(() => nowMs);

	return {
		ctx,
		audioElement,
		mediaSessionHandlers,
		startedSources: () => ctx.startedSources(),
		advance(seconds: number) {
			ctx.currentTime += seconds;
			nowMs += seconds * 1000;
		},
	};
}

function renderPlayingTimelinePlayer() {
	const hook = renderHook(() =>
		useAudioPlayer({ clockEstimate: CLOCK_ESTIMATE, outputMode: "direct" }),
	);
	act(() => hook.result.current.togglePlay());
	return hook;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(navigator, "mediaSession");
});

describe("useAudioPlayer sync state", () => {
	it("starts with idle sync metrics", () => {
		const { result } = renderHook(() => useAudioPlayer());

		expect(result.current.sync.state).toBe("idle");
		expect(result.current.sync.health).toBe("idle");
		expect(result.current.sync.targetDelaySeconds).toBe(1.5);
		expect(result.current.sync.canResync).toBe(false);
		expect(result.current.sync.isTimelineCalibrated).toBe(false);
		expect(result.current.sync.timelineMisses).toBe(0);
	});

	it("resync enters buffering without requiring AudioContext", () => {
		const { result } = renderHook(() => useAudioPlayer());

		act(() => {
			result.current.resyncAudio();
		});

		expect(result.current.sync.state).toBe("buffering");
		expect(result.current.sync.queuedSeconds).toBe(0);
		expect(result.current.sync.timelineMisses).toBe(0);
	});

	it("reports timeline calibration when a clock estimate is available", () => {
		const { result } = renderHook(() =>
			useAudioPlayer({ clockEstimate: CLOCK_ESTIMATE }),
		);

		expect(result.current.sync.isTimelineCalibrated).toBe(true);
	});

	it("stays paused when audio is reset while paused", () => {
		installFakeAudio();
		const { result } = renderHook(() => useAudioPlayer());

		act(() => result.current.togglePlay());
		act(() => result.current.togglePlay());
		act(() => result.current.resetAudio());

		expect(result.current.sync.state).toBe("paused");
	});
});

describe("useAudioPlayer timeline scheduling", () => {
	it("schedules contiguous timeline chunks monotonically without overlap", () => {
		const audio = installFakeAudio();
		const { result } = renderPlayingTimelinePlayer();
		const first = timelinePacket(0, 4800);
		const second = timelinePacket(4800, 4800);

		act(() => {
			result.current.processAudioData(first.data, first.timeline);
			result.current.processAudioData(second.data, second.timeline);
		});

		const [firstSource, secondSource] = audio.startedSources();
		expect(audio.startedSources()).toHaveLength(2);
		expect(secondSource.at).toBeCloseTo(firstSource.at + 0.1);
	});

	it("resumes at the timeline target after the queue drains during a gap", () => {
		const audio = installFakeAudio();
		const { result } = renderPlayingTimelinePlayer();
		const beforeGap = timelinePacket(0, 4800);
		act(() =>
			result.current.processAudioData(beforeGap.data, beforeGap.timeline),
		);

		audio.advance(3);
		const afterGap = timelinePacket(3 * FRAMES_PER_SECOND, 4800);
		act(() =>
			result.current.processAudioData(afterGap.data, afterGap.timeline),
		);

		expect(audio.startedSources().map((source) => source.at)).toEqual([
			11.5, 14.5,
		]);
		expect(result.current.sync.timelineMisses).toBe(0);
	});

	it("counts one underrun per gap instead of recovering on every packet", () => {
		const audio = installFakeAudio();
		const { result } = renderPlayingTimelinePlayer();
		const sendPackets = (firstFrameIndex: number) => {
			for (let index = 0; index < 5; index++) {
				const packet = timelinePacket(firstFrameIndex + index * 960, 960);
				act(() =>
					result.current.processAudioData(packet.data, packet.timeline),
				);
			}
		};

		sendPackets(0);
		audio.advance(3);
		sendPackets(3 * FRAMES_PER_SECOND);

		expect(audio.startedSources()).toEqual([
			{ at: 11.5, frames: 4800 },
			{ at: 14.5, frames: 4800 },
		]);
	});

	it("schedules pending audio when the next packet is not contiguous", () => {
		const audio = installFakeAudio();
		const { result } = renderPlayingTimelinePlayer();
		const first = timelinePacket(0, 960);
		const skippedAhead = timelinePacket(FRAMES_PER_SECOND, 960);

		act(() => {
			result.current.processAudioData(first.data, first.timeline);
			result.current.processAudioData(skippedAhead.data, skippedAhead.timeline);
		});

		expect(audio.startedSources()).toEqual([{ at: 11.5, frames: 960 }]);
	});
});

describe("useAudioPlayer packet handling", () => {
	it("ignores packets whose byte length is not whole float samples", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const audio = installFakeAudio();
		const { result } = renderPlayingTimelinePlayer();

		expect(() =>
			act(() => result.current.processAudioData(new ArrayBuffer(6))),
		).not.toThrow();
		expect(audio.startedSources()).toHaveLength(0);
		expect(warn).toHaveBeenCalledWith("[useAudioPlayer] Invalid audio frame:", {
			length: 6,
		});
	});

	it("asks a suspended context to resume once while the request is pending", () => {
		const audio = installFakeAudio({
			state: "suspended",
			resume: () => new Promise(() => undefined),
		});
		const { result } = renderPlayingTimelinePlayer();

		for (let index = 0; index < 10; index++) {
			const packet = timelinePacket(index * 960, 960);
			act(() => result.current.processAudioData(packet.data, packet.timeline));
		}

		expect(audio.ctx.resume).toHaveBeenCalledOnce();
	});

	it("reports a rejected resume instead of leaving it unhandled", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		installFakeAudio({
			state: "suspended",
			resume: () => Promise.reject(new Error("blocked")),
		});
		renderPlayingTimelinePlayer();

		await act(async () => {
			await Promise.resolve();
		});

		expect(warn).toHaveBeenCalledWith(
			"[useAudioPlayer] AudioContext resume failed:",
			expect.any(Error),
		);
	});

	it("keeps the quality snapshot while its visible values are unchanged", () => {
		installFakeAudio();
		const { result } = renderHook(() => useAudioPlayer());
		act(() => result.current.togglePlay());
		const initialQuality = result.current.quality;

		for (let index = 0; index < 40; index++) {
			act(() => result.current.processAudioData(new Float32Array(960).buffer));
		}

		expect(result.current.quality).toBe(initialQuality);
	});
});

describe("useAudioPlayer output controls", () => {
	it("routes media session play and pause through the player controls", () => {
		const { audioElement, mediaSessionHandlers } = installFakeAudio();
		const { result } = renderHook(() => useAudioPlayer());

		act(() => result.current.togglePlay());
		expect(result.current.isPlaying).toBe(true);

		act(() => mediaSessionHandlers.get("pause")?.());
		expect(result.current.isPlaying).toBe(false);
		expect(result.current.sync.state).toBe("paused");
		expect(audioElement.pause).toHaveBeenCalled();

		act(() => mediaSessionHandlers.get("play")?.());
		expect(result.current.isPlaying).toBe(true);
		expect(audioElement.play).toHaveBeenCalledTimes(2);
	});

	it("exposes the analyser once audio is ready without polling it into state", () => {
		const { ctx } = installFakeAudio();
		const { result } = renderHook(() => useAudioPlayer());

		expect(result.current.getAnalyser()).toBeNull();
		act(() => result.current.togglePlay());

		const [analyser] = ctx.analysers;
		expect(result.current.getAnalyser()).toBe(analyser);
		expect(analyser.getByteFrequencyData).not.toHaveBeenCalled();
	});

	it("keeps control identities stable across renders", () => {
		installFakeAudio();
		const { result, rerender } = renderHook(() => useAudioPlayer());
		const { togglePlay, ensureAudio, processAudioData } = result.current;

		act(() => togglePlay());
		rerender();

		expect(result.current.togglePlay).toBe(togglePlay);
		expect(result.current.ensureAudio).toBe(ensureAudio);
		expect(result.current.processAudioData).toBe(processAudioData);
	});

	it("does not re-render for every packet while sync status is unchanged", () => {
		installFakeAudio();
		let renders = 0;
		const { result } = renderHook(() => {
			renders += 1;
			return useAudioPlayer({
				outputMode: "direct",
				clockEstimate: CLOCK_ESTIMATE,
			});
		});
		act(() => result.current.togglePlay());
		const rendersBeforePackets = renders;

		for (let index = 0; index < 30; index++) {
			const packet = timelinePacket(index * 4800, 4800);
			act(() => result.current.processAudioData(packet.data, packet.timeline));
		}

		expect(renders - rendersBeforePackets).toBeLessThan(5);
	});
});
