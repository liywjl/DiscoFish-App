import { afterEach, expect, it, vi } from "vitest";
import { removeInput, saveInput } from "../channels/channel-inputs";
import { createTestRouter } from "../testing/audio-router";
import { testInput } from "../testing/channel";

afterEach(() => {
	vi.useRealTimers();
});

it("plays nothing an input captured before its mix ended once its partner comes back", () => {
	vi.useFakeTimers();
	const sent: number[] = [];
	const { router, frame, channel } = createTestRouter(
		["app_1", "app_2"],
		(level) => sent.push(+level.toFixed(2)),
	);

	// Input 1's packets wait for input 2's, which is running behind.
	frame(2, 0);
	frame(1, 0.11);
	frame(1, 0.22);
	removeInput(channel, "app_2");
	router.pruneMixers();
	// Minutes pass on the single-input path.
	vi.advanceTimersByTime(300_000);
	frame(1, 0.33);
	saveInput(channel, testInput("app_2"));
	router.pruneMixers();
	sent.length = 0;
	frame(1, 0.44);

	expect(sent).toEqual([0.44]);
});
