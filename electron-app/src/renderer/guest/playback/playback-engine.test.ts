import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import {
	asAudioContext,
	asAudioElement,
	FakeAudioContext,
	FakeAudioElement,
} from "../../testing/fake-audio";
import {
	type AudioOutputGraphOptions,
	createAudioOutputGraph,
} from "./audio-output-graph";
import { createPlaybackEngine } from "./playback-engine";

const CLOCK_ESTIMATE = { serverOffsetMs: 0, rttMs: 1, clientMidpointMs: 1000 };

function timelinePacket(firstFrameIndex: number, frameCount = 4800) {
	const timeline: TimelineAudioMetadata = {
		timelineKind: "channel",
		timelineId: "red",
		firstFrameIndex,
		frameCount,
		sampleRate: 48000,
		channels: 2,
		serverTimeMs: 1000,
	};
	return [new Float32Array(frameCount * 2).buffer, timeline] as const;
}

function createEngine() {
	const ctx = new FakeAudioContext();
	const audioElement = new FakeAudioElement();
	let nowMs = 1000;
	vi.spyOn(performance, "now").mockImplementation(() => nowMs);
	const createOutput = vi.fn((options: AudioOutputGraphOptions) =>
		createAudioOutputGraph(options, {
			createContext: () => asAudioContext(ctx),
			createAudioElement: () => asAudioElement(audioElement),
		}),
	);
	const engine = createPlaybackEngine({
		format: { sampleRate: 48000, channels: 2 },
		outputMode: "direct",
		clockEstimate: CLOCK_ESTIMATE,
		createOutput,
	});
	return {
		engine,
		ctx,
		audioElement,
		createOutput,
		advance(seconds: number) {
			ctx.currentTime += seconds;
			nowMs += seconds * 1000;
		},
	};
}

// A host on a 4096-frame quantum sends a period at a time, and a listener on the
// same quantum renders a period at a time, so its packets keep arriving at the
// same point of its render period. Returns where the first chunk after a 3s
// pause starts.
function resumeOnLargeBuffers(arrivalPhase: number) {
	const { engine, ctx, advance } = createEngine();
	const periodFrames = 4096;
	const periodMs = (periodFrames / 48000) * 1000;
	const startTime = ctx.currentTime;
	engine.play();
	const playedPeriods = [
		...Array.from({ length: 60 }, (_, period) => period),
		...Array.from({ length: 4 }, (_, period) => 96 + period),
	];
	const pauseEndMs = 96 * periodMs;
	let startsBeforeResume = 0;
	let elapsedMs = 0;
	const moveTo = (ms: number) => {
		advance((ms - elapsedMs) / 1000);
		vi.advanceTimersByTime(ms - elapsedMs);
		elapsedMs = ms;
		ctx.currentTime =
			startTime + (Math.floor(elapsedMs / periodMs) * periodMs) / 1000;
	};
	for (const period of playedPeriods) {
		const arrivalMs = (period + arrivalPhase) * periodMs;
		while (elapsedMs + 1 < arrivalMs) moveTo(elapsedMs + 1);
		moveTo(arrivalMs);
		if (arrivalMs < pauseEndMs)
			startsBeforeResume = ctx.startedSources().length;
		engine.push(...timelinePacket(period * periodFrames, periodFrames));
	}
	engine.release();
	return ctx.startedSources()[startsBeforeResume].at;
}

beforeEach(() => {
	vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("createPlaybackEngine", () => {
	it("notifies subscribers when playback starts", () => {
		const { engine } = createEngine();
		const listener = vi.fn();
		engine.subscribe(listener);

		engine.play();

		expect(listener).toHaveBeenCalled();
		expect(engine.snapshot()).toMatchObject({
			isPlaying: true,
			sync: { state: "buffering" },
		});
	});

	function livePacket(frame: number, frames = 4800) {
		const [audio, timeline] = timelinePacket(frame, frames);
		return [
			audio,
			{ ...timeline, serverTimeMs: 1000 + (frame / 48000) * 1000 },
		] as const;
	}

	function stallThenRecover() {
		const { engine, advance } = createEngine();
		engine.play();
		const framesPerPacket = 480;
		let frame = 0;
		const sendPackets = (count: number, advanceSeconds: number) => {
			for (let packet = 0; packet < count; packet++) {
				engine.push(...livePacket(frame, framesPerPacket));
				frame += framesPerPacket;
				advance(advanceSeconds);
			}
		};
		sendPackets(50, 0.01);
		advance(2.5);
		// The backlog arrives at once, and fills the jitter window with short gaps.
		sendPackets(250, 0);
		sendPackets(30, 0.01);
		return { engine, advance, sendPackets };
	}

	it("ends the warning on time when no more audio arrives", () => {
		vi.useFakeTimers();
		try {
			const { engine } = stallThenRecover();
			expect(engine.snapshot().sync.health).toBe("degraded");

			vi.advanceTimersByTime(6000);

			expect(engine.snapshot().sync.health).toBe("healthy");
		} finally {
			vi.useRealTimers();
		}
	});

	function livelyEngine() {
		const packetFrames = 960;
		const packetSeconds = packetFrames / 48000;
		const { engine, advance } = createEngine();
		let elapsedSeconds = 0;
		const pass = (seconds: number) => {
			advance(seconds);
			elapsedSeconds += seconds;
		};
		const sendAt = (seconds: number) =>
			engine.push(...livePacket(Math.round(seconds * 48000), packetFrames));
		const run = (seconds: number) => {
			for (let sent = 0; sent < seconds; sent += packetSeconds) {
				sendAt(elapsedSeconds);
				pass(packetSeconds);
			}
		};
		// After time away a timeline's first packet carries an old index, then jumps.
		const sendOldThenCurrent = (oldSeconds: number) => {
			sendAt(oldSeconds);
			pass(packetSeconds);
			sendAt(elapsedSeconds);
			pass(packetSeconds);
		};
		engine.play();
		run(3);
		return { engine, pass, run, sendOldThenCurrent };
	}

	it("doesn't add up late chunks from different channels", () => {
		const { engine, pass, run, sendOldThenCurrent } = livelyEngine();
		pass(5);

		engine.reset();
		sendOldThenCurrent(1);
		engine.reset();
		pass(0.5);
		sendOldThenCurrent(1);
		run(1);

		expect(engine.snapshot().sync.recentUnderruns).toBe(0);
	});

	it("doesn't add up late chunks seconds apart", () => {
		const { engine, pass, run, sendOldThenCurrent } = livelyEngine();
		pass(2.5);
		sendOldThenCurrent(3);
		pass(2.5);
		sendOldThenCurrent(5.54);
		run(1);

		expect(engine.snapshot().sync.recentUnderruns).toBe(0);
	});

	it("keeps warning for a while after a link stall drops audio", () => {
		const { engine, sendPackets } = stallThenRecover();

		sendPackets(100, 0.01);

		expect(engine.snapshot().sync.health).toBe("degraded");
	});

	it("stops warning once the link has been fine for a while", () => {
		const { engine, sendPackets } = stallThenRecover();

		sendPackets(600, 0.01);

		expect(engine.snapshot().sync.health).toBe("healthy");
	});

	it("doesn't warn after one late chunk, as the first after a capture pause is", () => {
		const { engine, advance } = createEngine();
		engine.play();
		for (let packet = 0; packet < 5; packet++) {
			engine.push(...livePacket(packet * 4800));
			advance(0.1);
		}
		advance(3);
		engine.push(...livePacket(5 * 4800));
		engine.push(...livePacket(3.5 * 48000));
		advance(1);
		engine.push(...livePacket(4.5 * 48000));

		expect(engine.snapshot().sync.recentUnderruns).toBe(0);
	});

	it("keeps the same snapshot while nothing visible changes", () => {
		const { engine } = createEngine();
		engine.play();
		const snapshot = engine.snapshot();

		engine.setOutputMode("media-stream");
		engine.setFormat({ sampleRate: 48000, channels: 2 });

		expect(engine.snapshot()).toBe(snapshot);
	});

	it("plays a short sound followed by silence", () => {
		vi.useFakeTimers();
		try {
			const { engine, ctx } = createEngine();
			engine.play();

			engine.push(...timelinePacket(0, 1920));
			engine.push(...timelinePacket(1920, 1920));
			vi.advanceTimersByTime(1000);

			expect(ctx.sources.length).toBeGreaterThan(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("doesn't schedule a partial chunk while packets keep arriving", () => {
		vi.useFakeTimers();
		try {
			const { engine, ctx } = createEngine();
			engine.play();

			engine.push(...timelinePacket(0, 960));
			vi.advanceTimersByTime(20);
			engine.push(...timelinePacket(960, 960));

			expect(ctx.sources.length).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("stops notifying a listener once it unsubscribes", () => {
		const { engine } = createEngine();
		const listener = vi.fn();
		const unsubscribe = engine.subscribe(listener);

		unsubscribe();
		engine.play();

		expect(listener).not.toHaveBeenCalled();
	});

	it("lets the page decide what the media Play key does", () => {
		const onMediaPlay = vi.fn();
		const setActionHandler = vi.fn();
		vi.stubGlobal("MediaMetadata", class {});
		Object.defineProperty(navigator, "mediaSession", {
			configurable: true,
			value: { setActionHandler },
		});
		const ctx = new FakeAudioContext();
		const engine = createPlaybackEngine({
			format: { sampleRate: 48000, channels: 2 },
			outputMode: "direct",
			onMediaPlay,
			createOutput: (options) =>
				createAudioOutputGraph(options, {
					createContext: () => asAudioContext(ctx),
					createAudioElement: () => asAudioElement(new FakeAudioElement()),
				}),
		});

		engine.ensureOutput();
		const [, play] =
			setActionHandler.mock.calls.find(([action]) => action === "play") ?? [];
		play();

		expect(onMediaPlay).toHaveBeenCalledOnce();
		expect(engine.snapshot().isPlaying).toBe(false);
		vi.unstubAllGlobals();
		Reflect.deleteProperty(navigator, "mediaSession");
	});

	it("ignores audio while paused", () => {
		const { engine, ctx } = createEngine();

		engine.push(...timelinePacket(0));

		expect(ctx.startedSources()).toHaveLength(0);
	});

	it("schedules timeline audio at its shared target", () => {
		const { engine, ctx } = createEngine();
		engine.play();

		engine.push(...timelinePacket(0));
		engine.push(...timelinePacket(4800));

		expect(ctx.startedSources()).toEqual([
			{ at: 11.5, frames: 4800 },
			{ at: expect.closeTo(11.6), frames: 4800 },
		]);
	});

	it("reports playing once audio is scheduled over a slow connection", () => {
		const { engine, advance } = createEngine();
		engine.play();
		const oneWayDelaySeconds = 0.1;
		advance(oneWayDelaySeconds);

		for (let packet = 0; packet < 20; packet++) {
			engine.push(...timelinePacket(packet * 480, 480));
			advance(0.01);
		}

		expect(engine.snapshot().sync.state).toBe("playing");
	});

	it("stops scheduled audio at once when switching streams", () => {
		const { engine, ctx } = createEngine();
		engine.play();
		engine.push(...timelinePacket(0));

		engine.reset();

		expect(ctx.sources[0].stop).toHaveBeenCalledWith();
		expect(engine.snapshot().sync.state).toBe("buffering");
	});

	it("does not carry the timeline across a restart of the host", () => {
		const { engine, ctx, advance } = createEngine();
		engine.play();
		const hostUptimeMs = 3_600_000;
		const estimate = { ...CLOCK_ESTIMATE, serverOffsetMs: hostUptimeMs };
		engine.setClock(estimate);
		const [audio, timeline] = timelinePacket(960_000);
		engine.push(audio, { ...timeline, serverTimeMs: 1000 + hostUptimeMs });

		engine.setClock(null);
		advance(5);
		engine.setClock(CLOCK_ESTIMATE);
		const [nextAudio, nextTimeline] = timelinePacket(0);
		engine.push(nextAudio, { ...nextTimeline, serverTimeMs: 6000 });
		const started = ctx.startedSources();

		expect(started[started.length - 1].at).toBeCloseTo(
			ctx.currentTime + 1.5,
			3,
		);
	});

	it("fades scheduled audio out on a manual resync", () => {
		const { engine, ctx } = createEngine();
		engine.play();
		engine.push(...timelinePacket(0));

		engine.resync();

		expect(ctx.sources[0].stop).toHaveBeenCalledWith(expect.closeTo(10.08));
		expect(engine.snapshot().sync.state).toBe("recovering");
	});

	it("does not count time spent paused as network jitter", () => {
		const { engine, advance } = createEngine();
		engine.play();
		for (let packet = 0; packet < 5; packet++) {
			engine.push(...timelinePacket(packet * 4800));
			advance(0.1);
		}

		engine.pause();
		advance(60);
		engine.play();
		engine.push(...timelinePacket(620 * 4800));

		expect(engine.snapshot().sync.maxJitterMs).toBe(0);
	});

	it("does not count a channel switch as network jitter", () => {
		const { engine, advance } = createEngine();
		engine.play();
		for (let packet = 0; packet < 5; packet++) {
			engine.push(...timelinePacket(packet * 4800));
			advance(0.1);
		}

		engine.reset();
		advance(0.5);
		engine.push(...timelinePacket(5 * 4800));

		expect(engine.snapshot().sync.maxJitterMs).toBe(0);
	});

	it("resumes after a pause at normal speed", () => {
		const { engine, ctx, advance } = createEngine();
		engine.play();
		engine.push(...timelinePacket(0));
		advance(0.1);
		engine.setClock({ ...CLOCK_ESTIMATE, serverOffsetMs: -30 });
		for (let packet = 1; packet < 20; packet++) {
			engine.push(...timelinePacket(packet * 4800));
			advance(0.1);
		}

		engine.pause();
		advance(60);
		engine.play();
		engine.setClock(CLOCK_ESTIMATE);
		const [audio, timeline] = timelinePacket(620 * 4800);
		engine.push(audio, { ...timeline, serverTimeMs: 1000 + 62_000 });
		const started = ctx.startedSources();

		expect(started[started.length - 1].frames).toBe(4800);
	});

	it("recovers automatically after repeated failures and keeps the miss count", () => {
		const { engine, ctx, advance } = createEngine();
		engine.play();
		engine.push(...timelinePacket(0));

		advance(2);
		engine.push(...timelinePacket(4800));
		engine.push(...timelinePacket(9600));

		expect(ctx.sources[0].stop).toHaveBeenCalledWith(expect.closeTo(12.08));
		advance(0.25);
		engine.setClock(CLOCK_ESTIMATE);
		expect(engine.snapshot().sync).toMatchObject({
			state: "recovering",
			timelineMisses: 2,
		});
	});

	it("rebuilds its output when played again after a release", () => {
		const { engine, ctx, createOutput } = createEngine();
		engine.play();

		engine.release();
		expect(ctx.close).toHaveBeenCalledOnce();
		expect(engine.snapshot().isPlaying).toBe(false);
		expect(engine.getAnalyser()).toBeNull();

		engine.play();
		expect(createOutput).toHaveBeenCalledTimes(2);
		expect(engine.snapshot().isPlaying).toBe(true);
	});

	it("resumes listeners together when their packets arrive at different points of a large audio buffer", () => {
		vi.useFakeTimers({
			toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
		});
		const justRendered = resumeOnLargeBuffers(0.02);
		const aboutToRender = resumeOnLargeBuffers(0.95);
		vi.useRealTimers();

		expect(Math.abs(aboutToRender - justRendered) * 1000).toBeLessThan(15);
	});
});
