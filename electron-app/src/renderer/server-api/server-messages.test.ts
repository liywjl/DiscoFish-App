import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWsUrl, parseControlMessage } from "./server-messages";

describe("makeWsUrl", () => {
	afterEach(() => vi.unstubAllGlobals());
	it.each([
		["http://192.168.1.20:5173/", "ws://192.168.1.20:5173/api/stream-ws"],
		["http://192.168.1.20:3456/", "ws://192.168.1.20:3456/api/stream-ws"],
		["http://127.0.0.1:49152/", "ws://127.0.0.1:49152/api/stream-ws"],
		["https://music.example/", "wss://music.example/api/stream-ws"],
		["https://192.168.1.20:3457/", "wss://192.168.1.20:3457/api/stream-ws"],
		["http://[::1]:5173/", "ws://[::1]:5173/api/stream-ws"],
	])("keeps the listener transport for %s", (href, expected) => {
		vi.stubGlobal("window", { location: new URL(href) });
		expect(makeWsUrl("/api/stream-ws")).toBe(expected);
	});
	it("supports an explicit port override", () => {
		vi.stubGlobal("window", { location: new URL("http://localhost:5173/") });
		expect(makeWsUrl("/api/stream-ws", 3456)).toBe(
			"ws://localhost:3456/api/stream-ws",
		);
	});
});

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
