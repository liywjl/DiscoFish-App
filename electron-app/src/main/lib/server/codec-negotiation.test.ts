import { describe, expect, it } from "vitest";
import { offersOpus, pickSubscriptionCodec } from "./codec-negotiation";

describe("pickSubscriptionCodec", () => {
	it("defaults to pcm for legacy clients that send no codecs", () => {
		expect(pickSubscriptionCodec(undefined, true)).toBe("pcm");
		expect(pickSubscriptionCodec(null, true)).toBe("pcm");
		expect(pickSubscriptionCodec("opus", true)).toBe("pcm");
		expect(pickSubscriptionCodec([], true)).toBe("pcm");
	});

	it("picks opus when offered and the encoder is ready", () => {
		expect(pickSubscriptionCodec(["opus", "pcm"], true)).toBe("opus");
		expect(pickSubscriptionCodec(["opus"], true)).toBe("opus");
		expect(pickSubscriptionCodec(["OPUS"], true)).toBe("opus");
	});

	it("falls back to pcm when the encoder is not ready", () => {
		expect(pickSubscriptionCodec(["opus", "pcm"], false)).toBe("pcm");
		expect(pickSubscriptionCodec(["opus"], false)).toBe("pcm");
	});

	it("respects preference order", () => {
		expect(pickSubscriptionCodec(["pcm", "opus"], true)).toBe("pcm");
		expect(pickSubscriptionCodec(["pcm-f32", "opus"], true)).toBe("pcm");
	});

	it("ignores unknown codecs", () => {
		expect(pickSubscriptionCodec(["flac", "opus"], true)).toBe("opus");
		expect(pickSubscriptionCodec(["flac", "aac"], true)).toBe("pcm");
		expect(pickSubscriptionCodec([42, { codec: "opus" }], true)).toBe("pcm");
	});
});

describe("offersOpus", () => {
	it("detects opus offers case-insensitively", () => {
		expect(offersOpus(["opus", "pcm"])).toBe(true);
		expect(offersOpus(["Opus"])).toBe(true);
		expect(offersOpus(["pcm"])).toBe(false);
		expect(offersOpus(undefined)).toBe(false);
		expect(offersOpus("opus")).toBe(false);
	});
});
