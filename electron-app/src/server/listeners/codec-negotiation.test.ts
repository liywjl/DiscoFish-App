import { describe, expect, it, vi } from "vitest";
import { pickSubscriptionCodec } from "./codec-negotiation";

const isReady = () => true;
const isNotReady = () => false;

describe("pickSubscriptionCodec", () => {
	it("defaults to pcm without a list of codecs", () => {
		expect(pickSubscriptionCodec(undefined, isReady)).toBe("pcm");
		expect(pickSubscriptionCodec(null, isReady)).toBe("pcm");
		expect(pickSubscriptionCodec("opus", isReady)).toBe("pcm");
		expect(pickSubscriptionCodec([], isReady)).toBe("pcm");
	});

	it("picks opus when offered and the encoder is ready", () => {
		expect(pickSubscriptionCodec(["opus", "pcm"], isReady)).toBe("opus");
		expect(pickSubscriptionCodec(["opus"], isReady)).toBe("opus");
		expect(pickSubscriptionCodec(["OPUS"], isReady)).toBe("opus");
	});

	it("falls back to pcm when the encoder is not ready", () => {
		expect(pickSubscriptionCodec(["opus", "pcm"], isNotReady)).toBe("pcm");
		expect(pickSubscriptionCodec(["opus"], isNotReady)).toBe("pcm");
	});

	it("respects preference order", () => {
		expect(pickSubscriptionCodec(["pcm", "opus"], isReady)).toBe("pcm");
	});

	it("ignores unknown codecs", () => {
		expect(pickSubscriptionCodec(["flac", "opus"], isReady)).toBe("opus");
		expect(pickSubscriptionCodec(["flac", "aac"], isReady)).toBe("pcm");
		expect(pickSubscriptionCodec([42, { codec: "opus" }], isReady)).toBe("pcm");
	});

	it("leaves the encoder alone unless opus is what the guest wants", () => {
		const isOpusReady = vi.fn(() => true);
		pickSubscriptionCodec(["pcm", "opus"], isOpusReady);
		expect(isOpusReady).not.toHaveBeenCalled();
	});
});
