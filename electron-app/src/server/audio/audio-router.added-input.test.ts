import { afterEach, expect, it, vi } from "vitest";
import { removeInput, saveInput } from "../channels/channel-inputs";
import { createTestRouter } from "../testing/audio-router";
import { testInput } from "../testing/channel";

const PACKET_MS = 20;
const PLAYING_LEVEL = 0.1;
const ADDED_LEVEL = 0.2;
const MIXED_LEVEL = +((PLAYING_LEVEL + ADDED_LEVEL) / Math.SQRT2).toFixed(3);

afterEach(() => {
	vi.useRealTimers();
});

function createChannelPlayingOneInput() {
	const sent: number[] = [];
	const { frame, channel } = createTestRouter(["app_1"], (level) =>
		sent.push(+level.toFixed(3)),
	);
	return { sent, frame, channel };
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
	const { sent, frame, channel } = createChannelPlayingOneInput();
	// The second app already plays into another channel.
	playBoth(frame, 50);

	sent.length = 0;
	saveInput(channel, testInput("app_2"));
	playBoth(frame, 50);

	expect(sent.length).toBeGreaterThanOrEqual(49);
	expect(new Set(sent)).toEqual(new Set([MIXED_LEVEL]));
});

it("mixes an input added again in without playing it alone", () => {
	vi.useFakeTimers();
	const { sent, frame, channel } = createChannelPlayingOneInput();
	saveInput(channel, testInput("app_2"));
	playBoth(frame, 50);

	// The second input is removed for a while, then added again.
	removeInput(channel, "app_2");
	playBoth(frame, 50);
	sent.length = 0;
	saveInput(channel, testInput("app_2"));
	playBoth(frame, 50);

	expect(sent.length).toBeGreaterThanOrEqual(49);
	expect(new Set(sent)).toEqual(new Set([MIXED_LEVEL]));
});
