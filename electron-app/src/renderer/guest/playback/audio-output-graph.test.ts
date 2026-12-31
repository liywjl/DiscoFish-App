import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asAudioContext,
	asAudioElement,
	FakeAudioContext,
	FakeAudioElement,
} from "../../testing/fake-audio";
import {
	type AudioOutputMode,
	createAudioOutputGraph,
	mediaElementWouldWarble,
} from "./audio-output-graph";

function createGraph(mode: AudioOutputMode = "media-stream") {
	const ctx = new FakeAudioContext();
	const audioElement = new FakeAudioElement();
	const graph = createAudioOutputGraph(
		{ sampleRate: 48000, volume: 0.8, mode },
		{
			createContext: () => asAudioContext(ctx),
			createAudioElement: () => asAudioElement(audioElement),
		},
	);
	const [gain] = ctx.gains;
	const [mediaDestination] = ctx.mediaDestinations;
	return { graph, ctx, audioElement, gain, mediaDestination };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("output device rate", () => {
	const desktop = {
		contextRate: 48000,
		deviceRate: 44100,
		userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/157.0",
		maxTouchPoints: 0,
	};

	it("avoids the media element when a desktop device runs at another rate", () => {
		expect(mediaElementWouldWarble(desktop)).toBe(true);
	});

	it("keeps the media element when the device matches", () => {
		expect(mediaElementWouldWarble({ ...desktop, deviceRate: 48000 })).toBe(
			false,
		);
	});

	it.each([
		["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5],
		["Android", "Mozilla/5.0 (Linux; Android 15) Chrome/157.0", 5],
		["iPad asking for desktop pages", "Mozilla/5.0 (Macintosh; Intel)", 5],
		["Android asking for desktop pages", "Mozilla/5.0 (X11; Linux x86_64)", 5],
	])("keeps the media element on %s, for background audio", (_name, userAgent, maxTouchPoints) => {
		expect(
			mediaElementWouldWarble({ ...desktop, userAgent, maxTouchPoints }),
		).toBe(false);
	});

	// Pausing it straight away would report a failed start, which reads as audio
	// being blocked in support reports, while the listener hears everything.
	it("doesn't start the media element when it won't be used", () => {
		const ctx = new FakeAudioContext();
		const audioElement = new FakeAudioElement();
		const graph = createAudioOutputGraph(
			{ sampleRate: 48000, volume: 0.8, mode: "media-stream" },
			{
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(audioElement),
				readDeviceRate: () => 44100,
			},
		);

		expect(audioElement.play).not.toHaveBeenCalled();
		graph.dispose();
	});

	it("goes silent on pause and returns on resume when playing directly", () => {
		const ctx = new FakeAudioContext();
		const graph = createAudioOutputGraph(
			{ sampleRate: 48000, volume: 0.8, mode: "direct" },
			{
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(new FakeAudioElement()),
			},
		);
		const [gain] = ctx.gains;

		graph.pausePlayback();
		expect(gain.disconnect).toHaveBeenLastCalledWith(ctx.destination);

		gain.connect.mockClear();
		graph.resumePlayback();
		expect(gain.connect).toHaveBeenCalledWith(ctx.destination);
		graph.dispose();
	});

	it("stays silent if the route changes while paused", () => {
		const ctx = new FakeAudioContext();
		const graph = createAudioOutputGraph(
			{ sampleRate: 48000, volume: 0.8, mode: "media-stream" },
			{
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(new FakeAudioElement()),
			},
		);
		const [gain] = ctx.gains;

		graph.pausePlayback();
		gain.connect.mockClear();
		graph.setMode("direct");

		expect(gain.connect).not.toHaveBeenCalledWith(ctx.destination);
		graph.dispose();
	});

	it("doesn't restart the media element if the route changes while paused", () => {
		const ctx = new FakeAudioContext();
		const audioElement = new FakeAudioElement();
		const graph = createAudioOutputGraph(
			{ sampleRate: 48000, volume: 0.8, mode: "direct" },
			{
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(audioElement),
			},
		);

		graph.pausePlayback();
		audioElement.play.mockClear();
		graph.setMode("media-stream");

		expect(audioElement.play).not.toHaveBeenCalled();
		graph.dispose();
	});

	it("plays directly when the media element would warble", () => {
		const ctx = new FakeAudioContext();
		const audioElement = new FakeAudioElement();
		const graph = createAudioOutputGraph(
			{ sampleRate: 48000, volume: 0.8, mode: "media-stream" },
			{
				createContext: () => asAudioContext(ctx),
				createAudioElement: () => asAudioElement(audioElement),
				readDeviceRate: () => 44100,
			},
		);

		expect(ctx.gains[0].connect).toHaveBeenCalledWith(ctx.destination);
		expect(ctx.gains[0].connect).not.toHaveBeenCalledWith(
			ctx.mediaDestinations[0],
		);
		graph.dispose();
	});
});

describe("createAudioOutputGraph", () => {
	it("plays through the media element in media-stream mode", () => {
		const { gain, mediaDestination, ctx, audioElement } = createGraph();

		expect(gain.gain.value).toBe(0.8);
		expect(gain.connect).toHaveBeenCalledWith(mediaDestination);
		expect(gain.connect).not.toHaveBeenCalledWith(ctx.destination);
		expect(audioElement.srcObject).toBe(mediaDestination.stream);
		expect(audioElement.play).toHaveBeenCalledOnce();
	});

	it("keeps the media stream fed with silence while no audio is scheduled", () => {
		const { graph, ctx, mediaDestination } = createGraph();
		const [silence] = ctx.constantSources;

		expect(silence.offset.value).toBe(0);
		expect(silence.connect).toHaveBeenCalledWith(mediaDestination);
		expect(silence.start).toHaveBeenCalledOnce();

		graph.dispose();
		expect(silence.stop).toHaveBeenCalledOnce();
	});

	it("switches to the context destination in direct mode", () => {
		const { graph, gain, ctx, audioElement } = createGraph();
		gain.connect.mockClear();

		graph.setMode("direct");

		expect(gain.disconnect).toHaveBeenCalled();
		expect(gain.connect).toHaveBeenCalledWith(graph.analyser);
		expect(gain.connect).toHaveBeenCalledWith(ctx.destination);
		expect(audioElement.pause).toHaveBeenCalled();
	});

	it("requests one resume at a time from a suspended context", () => {
		const { graph, ctx } = createGraph();
		ctx.state = "suspended";
		ctx.resume.mockImplementation(() => new Promise(() => undefined));

		graph.resume();
		graph.resume();

		expect(ctx.resume).toHaveBeenCalledOnce();
	});

	it("reports a rejected resume", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { graph, ctx } = createGraph();
		ctx.state = "suspended";
		ctx.resume.mockImplementation(() => Promise.reject(new Error("blocked")));

		graph.resume();
		await vi.waitFor(() => expect(warn).toHaveBeenCalled());

		expect(warn).toHaveBeenCalledWith(
			"[useAudioPlayer] AudioContext resume failed:",
			expect.any(Error),
		);
	});

	it("dips the gain for a resync and returns when the dip bottoms out", () => {
		const { graph, gain } = createGraph();

		const fadeOutEnd = graph.dipForResync();

		expect(fadeOutEnd).toBeCloseTo(10.08);
		expect(gain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
			0.8,
			expect.closeTo(10.24),
		);
	});

	it("releases the element and closes the context on dispose", () => {
		const { graph, ctx, audioElement, gain } = createGraph();

		graph.dispose();

		expect(audioElement.pause).toHaveBeenCalled();
		expect(audioElement.srcObject).toBeNull();
		expect(gain.disconnect).toHaveBeenCalled();
		expect(ctx.close).toHaveBeenCalledOnce();
		expect(ctx.onstatechange).toBeNull();
	});
});
