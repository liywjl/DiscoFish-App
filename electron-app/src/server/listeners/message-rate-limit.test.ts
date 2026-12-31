import { describe, expect, it } from "vitest";
import {
	createMessageRateLimiter,
	LISTENER_MESSAGE_LIMIT,
	type MessageVerdict,
} from "./message-rate-limit";

const limit = { ratePerSecond: 10, burst: 5, dropAllowance: 3 };

function checkMany(
	limiter: ReturnType<typeof createMessageRateLimiter>,
	count: number,
	now: number,
): MessageVerdict[] {
	return Array.from({ length: count }, () => limiter.check(now));
}

describe("listener message rate limit", () => {
	it("accepts a burst, then drops, then disconnects sustained abuse", () => {
		const limiter = createMessageRateLimiter(limit, 0);
		expect(checkMany(limiter, 5, 0)).toEqual(Array(5).fill("accept"));
		expect(checkMany(limiter, 3, 0)).toEqual(Array(3).fill("drop"));
		expect(limiter.check(0)).toBe("disconnect");
	});

	it("refills at the configured rate", () => {
		const limiter = createMessageRateLimiter(limit, 0);
		checkMany(limiter, 5, 0);
		expect(limiter.check(50)).toBe("drop");
		expect(limiter.check(100)).toBe("accept");
		expect(limiter.check(100)).toBe("drop");
	});

	it("forgives an occasional overflow once the client slows down", () => {
		const limiter = createMessageRateLimiter(limit, 0);
		checkMany(limiter, 8, 0);
		expect(checkMany(limiter, 5, 1000)).toEqual(Array(5).fill("accept"));
		expect(checkMany(limiter, 3, 1000)).toEqual(Array(3).fill("drop"));
	});

	it("never limits a listener's normal clock sync and subscribe traffic", () => {
		const limiter = createMessageRateLimiter(LISTENER_MESSAGE_LIMIT, 0);
		const verdicts: MessageVerdict[] = [];
		for (let now = 0; now < 60_000; now += 250) {
			verdicts.push(limiter.check(now));
		}
		expect(verdicts.every((verdict) => verdict === "accept")).toBe(true);
	});
});
