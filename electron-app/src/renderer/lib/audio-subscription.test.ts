import { describe, expect, it } from "vitest";
import {
	getAudioSubscriptionKey,
	shouldResetAudioForSubscriptionTransition,
} from "./audio-subscription";

describe("audio subscription reset decisions", () => {
	it("prefers channel subscription keys over stream keys", () => {
		expect(getAudioSubscriptionKey("channel_1", "stream_1")).toBe(
			"channel:channel_1",
		);
		expect(getAudioSubscriptionKey(null, "stream_1")).toBe("stream:stream_1");
		expect(getAudioSubscriptionKey(null, null)).toBe(null);
	});

	it("resets when a new active subscription appears", () => {
		expect(
			shouldResetAudioForSubscriptionTransition(
				null,
				"stream:debug_tone_440hz",
			),
		).toBe(true);
		expect(
			shouldResetAudioForSubscriptionTransition("stream:one", "channel:main"),
		).toBe(true);
	});

	it("does not reset when a stream ends and the active key becomes empty", () => {
		expect(
			shouldResetAudioForSubscriptionTransition(
				"stream:debug_tone_440hz",
				null,
			),
		).toBe(false);
	});

	it("does not reset when the active subscription key is unchanged", () => {
		expect(
			shouldResetAudioForSubscriptionTransition("channel:main", "channel:main"),
		).toBe(false);
	});
});
