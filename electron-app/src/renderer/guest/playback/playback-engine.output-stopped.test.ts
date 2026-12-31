import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import {
	asAudioContext,
	asAudioElement,
	FakeAudioContext,
	FakeAudioElement,
} from "../../testing/fake-audio";
import { createAudioOutputGraph } from "./audio-output-graph";
import { createPlaybackEngine } from "./playback-engine";

const PACKET_FRAMES = 4800;
const PACKET_SECONDS = PACKET_FRAMES / 48000;

function playingEngine() {
	const ctx = new FakeAudioContext();
	let nowMs = 1000;
	vi.spyOn(performance, "now").mockImplementation(() => nowMs);
	const engine = createPlaybackEngine({
		format: { sampleRate: 48000, channels: 2 },
		outputMode: "direct",
		clockEstimate: { serverOffsetMs: 0, rttMs: 1, clientMidpointMs: 1000 },
		createOutput: (options) =>
			createAudioOutputGraph(options, {
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(new FakeAudioElement()),
			}),
	});
	engine.play();
	let frame = 0;
	// Packets keep arriving from the host whatever has happened to the output.
	const receiveFor = (seconds: number) => {
		for (let sent = 0; sent < seconds; sent += PACKET_SECONDS) {
			const timeline: TimelineAudioMetadata = {
				timelineKind: "channel",
				timelineId: "red",
				firstFrameIndex: frame,
				frameCount: PACKET_FRAMES,
				sampleRate: 48000,
				channels: 2,
				serverTimeMs: 1000 + (frame / 48000) * 1000,
			};
			engine.push(new Float32Array(PACKET_FRAMES * 2).buffer, timeline);
			frame += PACKET_FRAMES;
			nowMs += PACKET_SECONDS * 1000;
			if (ctx.state === "running") ctx.currentTime += PACKET_SECONDS;
		}
	};
	return { engine, ctx, receiveFor };
}

beforeEach(() => {
	vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

it("reports a playback error while packets arrive and the output stays suspended", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);
	expect(engine.snapshot().sync.state).toBe("playing");

	ctx.state = "suspended";
	receiveFor(3);

	expect(engine.snapshot().sync.state).toBe("error");
});

it("says nothing about a brief suspension", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);

	ctx.state = "suspended";
	receiveFor(0.5);
	ctx.state = "running";
	receiveFor(3);

	expect(engine.snapshot().sync.state).toBe("playing");
});

it("clears the error once the output is running again", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);
	ctx.state = "suspended";
	receiveFor(3);

	ctx.state = "running";
	receiveFor(3);

	expect(engine.snapshot().sync.state).not.toBe("error");
});

it("leaves a paused listener paused", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);
	engine.pause();

	ctx.state = "suspended";
	receiveFor(3);

	expect(engine.snapshot().sync.state).toBe("paused");
});

it("reports it again after pause and play leave the output suspended", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);
	ctx.state = "suspended";
	receiveFor(3);

	engine.pause();
	engine.play();
	receiveFor(3);

	expect(engine.snapshot().sync.state).toBe("error");
});

it("stops scheduling audio that can never play, and starts again with the output", () => {
	const { engine, ctx, receiveFor } = playingEngine();
	receiveFor(3);
	ctx.state = "suspended";
	receiveFor(3);
	const sourcesWhenStopped = ctx.sources.length;

	receiveFor(30);
	expect(ctx.sources.length).toBe(sourcesWhenStopped);

	ctx.state = "running";
	receiveFor(1);
	expect(ctx.sources.length).toBeGreaterThan(sourcesWhenStopped);
	expect(engine.snapshot().sync.state).not.toBe("error");
});
