import { describe, expect, it } from "vitest";
import { parseListenerMessage } from "./listener-protocol";

function parse(message: unknown) {
	return parseListenerMessage(Buffer.from(JSON.stringify(message)));
}

describe("parseListenerMessage", () => {
	it("reads channel and legacy stream subscriptions", () => {
		expect(
			parse({ type: "subscribe", channelId: "main", codecs: ["opus"] }),
		).toEqual({
			type: "subscribe",
			channelId: "main",
			streamId: undefined,
			codecs: ["opus"],
		});
		const legacy = parse({ type: "subscribe", streamId: 7 });
		expect(legacy).toMatchObject({ streamId: "7" });
		expect(legacy).not.toHaveProperty("channelId", expect.anything());
	});

	it("treats empty ids as no target", () => {
		expect(parse({ type: "subscribe", channelId: "" })).toEqual({
			type: "subscribe",
			channelId: undefined,
		});
	});

	it("passes loose numbers through for clamping", () => {
		expect(
			parse({ type: "subscribe_debug_tone", frequencyHz: "880" }),
		).toMatchObject({ frequencyHz: 880, gain: Number.NaN });
		expect(parse({ type: "clock_sync_request", clientTimeMs: 12 })).toEqual({
			type: "clock_sync_request",
			clientTimeMs: 12,
		});
	});

	it("ignores unknown types, non-objects and malformed JSON", () => {
		expect(parse({ type: "shutdown" })).toBeNull();
		expect(parse(["subscribe"])).toBeNull();
		expect(parseListenerMessage(Buffer.from("{nope"))).toBeNull();
	});

	it.each([
		'{"type":"subscribe","channelId":{"toString":null,"valueOf":null}}',
		'{"type":"subscribe","streamId":{"toString":1}}',
		'{"type":"clock_sync_request","clientTimeMs":{"toString":null,"valueOf":null}}',
		'{"type":"subscribe_debug_tone","gain":{"valueOf":1,"toString":1}}',
	])("rejects a value that can't be converted: %s", (frame) => {
		expect(parseListenerMessage(Buffer.from(frame))).toBeNull();
	});
});
