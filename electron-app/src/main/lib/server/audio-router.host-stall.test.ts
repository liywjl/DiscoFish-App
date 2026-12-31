import { HelperFrameKind } from "@discofish/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createAudioRouter } from "./audio-router";
import { ChannelMap, StreamChannelIndex } from "./channel-map";
import { removeChannelInput } from "./channel-store";
import { mixSamples } from "./channelMixer";
import type { ChannelState, StreamState } from "./state-types";

const HEADER = 8;
const FRAMES = 960;
const PACKET_MS = 20;
const STEADY_LEVEL = 0.1;
const OTHER_LEVEL = 0.2;
const MIXED_LEVEL = (STEADY_LEVEL + OTHER_LEVEL) / Math.SQRT2;

afterEach(() => {
	vi.useRealTimers();
});

function createMixedChannel() {
	const channels = new ChannelMap();
	const channel = {
		id: "c",
		name: "c",
		inputs: [],
		streamIds: ["window_1", "window_2"],
		clients: new Set([{}]),
	} as unknown as ChannelState;
	channels.set("c", channel);
	const streams = new Map([
		["window_1", { clients: new Set() }],
		["window_2", { clients: new Set() }],
	]) as unknown as Map<string, StreamState>;
	const sent: number[] = [];
	const router = createAudioRouter({
		streams,
		channelIndex: new StreamChannelIndex(() => channels),
		fanout: {
			send: (_kind, _id, payload) => sent.push(payload.readFloatLE(0)),
		},
		metrics: {
			audio: {
				inputSamplesClipped: 0,
				inputSamplesInvalid: 0,
				encodeErrors: 0,
			},
		} as never,
		diagnostics: { record() {} } as never,
		mix: mixSamples,
	});
	const frame = (id: number, level: number) => {
		const b = Buffer.alloc(HEADER + FRAMES * 8);
		b.writeUInt32LE(HelperFrameKind.window, 0);
		b.writeUInt32LE(id, 4);
		for (let i = 0; i < FRAMES * 2; i++) b.writeFloatLE(level, HEADER + i * 4);
		router.route(b);
	};
	return { sent, frame, channels, channel };
}

it("keeps every input in a mix when the host itself stalls", () => {
	vi.useFakeTimers();
	const { sent, frame } = createMixedChannel();
	const playSteadily = (packets: number) => {
		for (let i = 0; i < packets; i++) {
			frame(1, STEADY_LEVEL);
			frame(2, OTHER_LEVEL);
			vi.advanceTimersByTime(PACKET_MS);
		}
	};
	playSteadily(50);

	// The host is busy for 300ms. Both inputs' audio waits in the host's pipes
	// and is read one input after the other once it runs again.
	vi.advanceTimersByTime(300);
	sent.length = 0;
	for (let i = 0; i < 15; i++) frame(1, STEADY_LEVEL);
	for (let i = 0; i < 15; i++) frame(2, OTHER_LEVEL);
	vi.advanceTimersByTime(0);
	playSteadily(50);

	const levels = sent.map((level) => +level.toFixed(3));
	expect(levels.length).toBeGreaterThanOrEqual(64);
	expect(new Set(levels)).toEqual(new Set([+MIXED_LEVEL.toFixed(3)]));
});

it("keeps every input in a mix when a packet was already on its way as the host stalled", () => {
	vi.useFakeTimers();
	const { sent, frame } = createMixedChannel();
	playSteadily(frame, 50);

	// One more packet of the second input is on its way from the capture helper
	// when the host stalls for 300ms, so it arrives on its own, and both inputs'
	// waiting audio follows a few milliseconds later.
	vi.advanceTimersByTime(300);
	sent.length = 0;
	frame(2, OTHER_LEVEL);
	vi.advanceTimersByTime(7);
	for (let i = 0; i < 14; i++) frame(2, OTHER_LEVEL);
	for (let i = 0; i < 15; i++) frame(1, STEADY_LEVEL);
	vi.advanceTimersByTime(PACKET_MS);
	playSteadily(frame, 50);

	const levels = sent.map((level) => +level.toFixed(3));
	expect(levels.length).toBeGreaterThanOrEqual(64);
	expect(new Set(levels)).toEqual(new Set([+MIXED_LEVEL.toFixed(3)]));
});

it("plays an input resuming alone at once when the other stopped earlier", () => {
	vi.useFakeTimers();
	const { sent, frame } = createMixedChannel();
	playSteadily(frame, 50);
	for (let i = 0; i < 50; i++) {
		frame(2, OTHER_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}
	vi.advanceTimersByTime(2000);
	sent.length = 0;

	frame(2, OTHER_LEVEL);
	vi.advanceTimersByTime(0);
	expect(sent).toHaveLength(1);
});

it("plays the other input's waiting audio when an input is removed during a stall", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createMixedChannel();
	playSteadily(frame, 50);

	// The host is busy for 300ms while someone removes the second input. Its
	// waiting audio is read first, then the first input's, then the removal.
	vi.advanceTimersByTime(300);
	sent.length = 0;
	for (let i = 0; i < 15; i++) frame(2, OTHER_LEVEL);
	for (let i = 0; i < 15; i++) frame(1, STEADY_LEVEL);
	removeChannelInput(channels, channel, "window_2");
	vi.advanceTimersByTime(0);
	for (let i = 0; i < 50; i++) {
		frame(1, STEADY_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}

	expect(sent).toHaveLength(65);
	expect(new Set(sent.map((level) => +level.toFixed(3)))).toEqual(
		new Set([STEADY_LEVEL]),
	);
});

it("plays an input's waiting audio before its next packet when the other input is removed during a stall", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createMixedChannel();
	playSteadily(frame, 50);

	// This time the first input's waiting audio is read first, and its next
	// packet arrives before the mix has finished waiting for the other input.
	const NEXT_LEVEL = 0.3;
	vi.advanceTimersByTime(300);
	sent.length = 0;
	for (let i = 0; i < 15; i++) frame(1, STEADY_LEVEL);
	removeChannelInput(channels, channel, "window_2");
	for (let i = 0; i < 15; i++) frame(2, OTHER_LEVEL);
	for (let i = 0; i < 50; i++) {
		frame(1, NEXT_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}

	const levels = sent.map((level) => +level.toFixed(3));
	expect(levels).toEqual([
		...Array(15).fill(STEADY_LEVEL),
		...Array(50).fill(NEXT_LEVEL),
	]);
});

it("plays an input's waiting audio when the other input is removed after the mix waited for it", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createMixedChannel();
	playSteadily(frame, 50);

	// The second input's waiting audio is read first, so a mix that waits to
	// see whether the first input is back holds its audio until its next packet.
	// The second input is removed before that packet arrives.
	const NEXT_LEVEL = 0.3;
	vi.advanceTimersByTime(300);
	sent.length = 0;
	for (let i = 0; i < 15; i++) frame(2, OTHER_LEVEL);
	for (let i = 0; i < 15; i++) frame(1, STEADY_LEVEL);
	vi.advanceTimersByTime(0);
	removeChannelInput(channels, channel, "window_2");
	for (let i = 0; i < 50; i++) {
		vi.advanceTimersByTime(PACKET_MS);
		frame(1, NEXT_LEVEL);
	}

	const levels = sent.map((level) => +level.toFixed(3));
	expect(levels).toHaveLength(65);
	expect(levels.slice(0, 15)).not.toContain(NEXT_LEVEL);
	expect(levels.slice(15)).toEqual(Array(50).fill(NEXT_LEVEL));
});

it("drops what an input held before a pause when the other input is removed meanwhile", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createMixedChannel();
	playSteadily(frame, 50);

	// The second input's player pauses, and the first's 100ms later, so the mix
	// holds the first input's last 80ms waiting for the second. While both are
	// paused, the second input is removed.
	for (let i = 0; i < 5; i++) {
		frame(1, STEADY_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}
	vi.advanceTimersByTime(3000);
	removeChannelInput(channels, channel, "window_2");
	sent.length = 0;

	const NEXT_LEVEL = 0.3;
	for (let i = 0; i < 5; i++) {
		frame(1, NEXT_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}

	expect(sent.map((level) => +level.toFixed(3))).toEqual(
		Array(5).fill(NEXT_LEVEL),
	);
});

function playSteadily(
	frame: (id: number, level: number) => void,
	packets: number,
) {
	for (let i = 0; i < packets; i++) {
		frame(1, STEADY_LEVEL);
		frame(2, OTHER_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}
}
