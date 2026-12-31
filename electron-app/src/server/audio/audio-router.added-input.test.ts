import { HelperFrameKind } from "@discofish/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { ChannelMap, StreamChannelIndex } from "../channels/channel-map";
import { addChannelInput } from "../channels/channel-store";
import type { ChannelState, StreamState } from "../server-state";
import { createAudioRouter } from "./audio-router";
import { mixSamples } from "./mix/mix-samples";

const HEADER = 8;
const FRAMES = 960;
const PACKET_MS = 20;
const PLAYING_LEVEL = 0.1;
const ADDED_LEVEL = 0.2;
const MIXED_LEVEL = +((PLAYING_LEVEL + ADDED_LEVEL) / Math.SQRT2).toFixed(3);

afterEach(() => {
	vi.useRealTimers();
});

function createChannelPlayingOneInput() {
	const channels = new ChannelMap();
	const channel = {
		id: "c",
		name: "c",
		inputs: [],
		streamIds: ["app_1"],
		clients: new Set([{}]),
	} as unknown as ChannelState;
	channels.set("c", channel);
	const streams = new Map([
		["app_1", { clients: new Set() }],
		["app_2", { clients: new Set() }],
	]) as unknown as Map<string, StreamState>;
	const sent: number[] = [];
	const router = createAudioRouter({
		streams,
		channelIndex: new StreamChannelIndex(() => channels),
		fanout: {
			send: (_kind, _id, payload) =>
				sent.push(+payload.readFloatLE(0).toFixed(3)),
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
		b.writeUInt32LE(HelperFrameKind.app, 0);
		b.writeUInt32LE(id, 4);
		for (let i = 0; i < FRAMES * 2; i++) b.writeFloatLE(level, HEADER + i * 4);
		router.route(b);
	};
	return { sent, frame, channels, channel };
}

function playBoth(frame: (id: number, level: number) => void, packets: number) {
	for (let i = 0; i < packets; i++) {
		frame(2, ADDED_LEVEL);
		frame(1, PLAYING_LEVEL);
		vi.advanceTimersByTime(PACKET_MS);
	}
}

it("mixes an added input in without playing it alone in place of the input already playing", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createChannelPlayingOneInput();
	// The second app already plays into another channel.
	playBoth(frame, 50);

	sent.length = 0;
	addChannelInput(channels, channel, "app_2");
	playBoth(frame, 50);

	expect(sent.length).toBeGreaterThanOrEqual(49);
	expect(new Set(sent)).toEqual(new Set([MIXED_LEVEL]));
});

it("mixes an input added again in without playing it alone", () => {
	vi.useFakeTimers();
	const { sent, frame, channels, channel } = createChannelPlayingOneInput();
	addChannelInput(channels, channel, "app_2");
	playBoth(frame, 50);

	// The second input is removed for a while, then added again.
	channel.streamIds = ["app_1"];
	channels.markInputsChanged();
	playBoth(frame, 50);
	sent.length = 0;
	addChannelInput(channels, channel, "app_2");
	playBoth(frame, 50);

	expect(sent.length).toBeGreaterThanOrEqual(49);
	expect(new Set(sent)).toEqual(new Set([MIXED_LEVEL]));
});
