import { afterEach, expect, it, vi } from "vitest";
import { createTestRouter } from "../testing/audio-router";

const PACKET_MS = 20;
const STALE_MS = 200;

afterEach(() => {
	vi.useRealTimers();
});

function createThreeInputChannel() {
	const sentAt: number[] = [];
	const { frame } = createTestRouter(["app_1", "app_2", "app_3"], () =>
		sentAt.push(Date.now()),
	);
	return { sentAt, frame: (id: number) => frame(id, 0.1) };
}

it("sends a continuing input's waiting audio at once when two other inputs stop together", () => {
	vi.useFakeTimers();
	const { sentAt, frame } = createThreeInputChannel();
	for (let i = 0; i < 50; i++) {
		frame(1);
		frame(2);
		frame(3);
		vi.advanceTimersByTime(PACKET_MS);
	}
	// A paused player's recorder goes quiet at the moment another player in the
	// channel closes its stream between tracks. That player's last period
	// leaves a packet over.
	const stoppedAt = Date.now();
	frame(1);
	frame(2);
	vi.advanceTimersByTime(5);
	frame(3);
	frame(3);
	vi.advanceTimersByTime(PACKET_MS - 5);
	for (
		let elapsed = PACKET_MS;
		elapsed <= STALE_MS + 40;
		elapsed += PACKET_MS
	) {
		frame(1);
		vi.advanceTimersByTime(PACKET_MS);
	}

	// The continuing input's audio waited until both went stale, so it all goes
	// out together, as a backlog does.
	const afterQuiet = sentAt.filter((at) => at - stoppedAt > 3 * PACKET_MS);
	expect(new Set(afterQuiet.slice(0, 9)).size).toBe(1);
});
