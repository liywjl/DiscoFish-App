// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StreamFollower } from "./stream-follower";
import { audioStream } from "./testing/captures";

const [first, second] = [audioStream(10), audioStream(11)];

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

function followerOn(serial: number, streams = [first, second]) {
	const follower = new StreamFollower();
	follower.next(streams);
	follower.moveTo(serial);
	return follower;
}

describe("following an app with several streams", () => {
	it("starts on the app's first stream", () => {
		expect(new StreamFollower().next([first, second])).toBe(10);
	});

	it("moves off a silent stream to one that may be playing", () => {
		const follower = followerOn(10);

		vi.advanceTimersByTime(4000);

		expect(follower.next([first, second])).toBe(11);
	});

	it("waits longer on a stream that has played, for the next song", () => {
		const follower = followerOn(10);
		follower.hearSound();

		vi.advanceTimersByTime(10_000);
		expect(follower.next([first, second])).toBe(10);
		vi.advanceTimersByTime(25_000);
		expect(follower.next([first, second])).toBe(11);
	});

	it("stays on a stream that has sound", () => {
		const follower = followerOn(10);

		vi.advanceTimersByTime(4000);
		follower.hearSound();

		expect(follower.next([first, second])).toBe(10);
	});

	it("stays on its only stream through silence", () => {
		const follower = followerOn(10, [first]);

		vi.advanceTimersByTime(60_000);

		expect(follower.next([first])).toBe(10);
	});

	it("has nothing to follow when the app closes its streams", () => {
		expect(followerOn(10).next([])).toBeNull();
	});
});
