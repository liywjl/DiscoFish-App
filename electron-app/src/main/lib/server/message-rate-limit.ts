export type MessageVerdict = "accept" | "drop" | "disconnect";

export interface MessageRateLimit {
	ratePerSecond: number;
	burst: number;
	dropAllowance: number;
}

export const LISTENER_MESSAGE_LIMIT: MessageRateLimit = {
	ratePerSecond: 20,
	burst: 40,
	dropAllowance: 200,
};

class TokenBucket {
	private tokens: number;
	private updatedAt: number;

	constructor(
		private readonly capacity: number,
		private readonly tokensPerMs: number,
		now: number,
	) {
		this.tokens = capacity;
		this.updatedAt = now;
	}

	take(now: number): boolean {
		const elapsedMs = Math.max(0, now - this.updatedAt);
		this.tokens = Math.min(
			this.capacity,
			this.tokens + elapsedMs * this.tokensPerMs,
		);
		this.updatedAt = now;
		if (this.tokens < 1) return false;
		this.tokens -= 1;
		return true;
	}
}

export function createMessageRateLimiter(
	limit: MessageRateLimit,
	now: number,
): { check: (now: number) => MessageVerdict } {
	const tokensPerMs = limit.ratePerSecond / 1000;
	const messages = new TokenBucket(limit.burst, tokensPerMs, now);
	const drops = new TokenBucket(limit.dropAllowance, tokensPerMs, now);
	return {
		check(now) {
			if (messages.take(now)) return "accept";
			return drops.take(now) ? "drop" : "disconnect";
		},
	};
}
