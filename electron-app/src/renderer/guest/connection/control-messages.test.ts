import { describe, expect, it } from "vitest";
import { parseControlMessage } from "./control-messages";

describe("parseControlMessage", () => {
	it("accepts well-formed control messages", () => {
		const message = {
			type: "channels",
			channels: [],
			config: { sampleRate: 48000, channels: 2 },
		};
		expect(parseControlMessage(JSON.stringify(message))).toEqual(message);
		expect(
			parseControlMessage(
				'{"type":"clock_sync_response","clientTimeMs":1,"serverTimeMs":2}',
			),
		).toEqual({
			type: "clock_sync_response",
			clientTimeMs: 1,
			serverTimeMs: 2,
		});
	});

	it.each([
		["invalid JSON", "{nope"],
		["a non-object", "[1,2]"],
		["null", "null"],
		["an unknown type", '{"type":"surprise"}'],
		["an inherited key as type", '{"type":"toString"}'],
		["channels without an array", '{"type":"channels","channels":null}'],
		[
			"a bad server config",
			'{"type":"channels","channels":[],"config":{"sampleRate":"48k"}}',
		],
		["a tone without a label", '{"type":"debug_tone_started"}'],
		[
			"a clock sync response with a string time",
			'{"type":"clock_sync_response","clientTimeMs":"1","serverTimeMs":2}',
		],
		[
			"a subscription with a numeric channel",
			'{"type":"subscribed","channelId":3,"channelName":"Red"}',
		],
	])("rejects %s", (_label, data) => {
		expect(parseControlMessage(data)).toBeNull();
	});
});
