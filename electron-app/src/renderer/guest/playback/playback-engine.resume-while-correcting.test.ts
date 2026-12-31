import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asAudioContext,
	asAudioElement,
	FakeAudioContext,
	FakeAudioElement,
} from "../../testing/fake-audio";
import { createAudioOutputGraph } from "./audio-output-graph";
import { createPlaybackEngine } from "./playback-engine";

const SR = 48000;
const PACKET = 960;

// The real engine, end to end: music stops mid-note while drift correction is under way,
// and comes back seconds later with the player's fade-in, so its first frames are silence.
function pauseAndResume(correcting: boolean) {
	const ctx = new FakeAudioContext();
	const element = new FakeAudioElement();
	let nowMs = 1000;
	vi.spyOn(performance, "now").mockImplementation(() => nowMs);
	const engine = createPlaybackEngine({
		format: { sampleRate: SR, channels: 2 },
		outputMode: "direct",
		clockEstimate: { serverOffsetMs: 0, rttMs: 1, clientMidpointMs: 1000 },
		createOutput: (options) =>
			createAudioOutputGraph(options, {
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(element),
			}),
	});
	engine.play();
	const advance = (seconds: number) => {
		ctx.currentTime += seconds;
		nowMs += seconds * 1000;
		vi.advanceTimersByTime(seconds * 1000);
	};
	const send = (
		frame: number,
		serverFrame: number,
		level: (i: number) => number,
	) => {
		const samples = new Float32Array(PACKET * 2);
		for (let i = 0; i < PACKET; i++) {
			samples[i * 2] = level(i);
			samples[i * 2 + 1] = level(i);
		}
		engine.push(samples.buffer, {
			timelineKind: "channel",
			timelineId: "red",
			firstFrameIndex: frame,
			frameCount: PACKET,
			sampleRate: SR,
			channels: 2,
			serverTimeMs: 1000 + (serverFrame / SR) * 1000,
		});
	};

	const packetSeconds = PACKET / SR;
	let frame = 0;
	const loud = () => 0.5;
	for (let i = 0; i < 100; i++) {
		send(frame, frame, loud);
		frame += PACKET;
		advance(packetSeconds);
	}
	if (correcting) {
		// Three of the host's small drift steps put the listener about 30ms early.
		for (let i = 0; i < 3; i++) {
			frame += 480;
			for (let p = 0; p < 10; p++) {
				send(frame, frame, loud);
				frame += PACKET;
				advance(packetSeconds);
			}
		}
	}
	const rateWhenMusicStopped = engine.snapshot().sync.playbackRate;

	// Paused for 3s. The host moves its counter on over the gap.
	advance(3);
	frame += 3 * SR;
	const firstAfter = ctx.startedSources().length;
	for (let i = 0; i < 20; i++) {
		const start = i * PACKET;
		send(frame, frame, (k) => 0.5 * Math.min(1, (start + k) / 9600));
		frame += PACKET;
		advance(packetSeconds);
	}
	const resumed = ctx.sources.slice(firstAfter).filter((s) => s.buffer)[0];
	const left = (
		resumed.buffer as NonNullable<typeof resumed.buffer>
	).getChannelData(0);
	engine.release();
	return {
		rateWhenMusicStopped,
		firstFrames: [...left.slice(0, 5)].map((v) => +v.toFixed(4)),
	};
}

describe("audio after a pause during correction", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		vi.spyOn(console, "log").mockImplementation(() => undefined);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("starts from the fade-in's silence with no correction", () => {
		const { rateWhenMusicStopped, firstFrames } = pauseAndResume(false);
		expect(rateWhenMusicStopped).toBe(1);
		expect(Math.max(...firstFrames)).toBeLessThan(0.01);
	});

	it("starts from the fade-in's silence during correction too", () => {
		const { rateWhenMusicStopped, firstFrames } = pauseAndResume(true);
		expect(rateWhenMusicStopped).not.toBe(1);
		expect(Math.max(...firstFrames)).toBeLessThan(0.01);
	});
});
