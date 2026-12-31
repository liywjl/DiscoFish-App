import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	ChannelInfo,
	ControlMessage,
	StreamInfo,
} from "../../shared/listener-messages";
import { makeWsUrl, parseControlMessage } from "./ws";

// Test the type guards and message structure
describe("ControlMessage types", () => {
	it("streams message has correct structure", () => {
		const msg: ControlMessage = {
			type: "streams",
			streams: [
				{ id: "stream_1", appName: "Chrome", appPid: 1234, clientCount: 2 },
			],
			channels: [
				{
					id: "ch_1",
					name: "Channel 1",
					inputs: [],
					streamIds: [],
					listenerCount: 1,
				},
			],
			config: { sampleRate: 48000, channels: 2 },
		};

		expect(msg.type).toBe("streams");
		expect(msg.streams).toHaveLength(1);
		expect(msg.streams[0].appName).toBe("Chrome");
		expect(msg.config?.sampleRate).toBe(48000);
	});

	it("subscribed message with channel has correct structure", () => {
		const msg: ControlMessage = {
			type: "subscribed",
			channelId: "ch_abc",
			channelName: "My Channel",
		};

		expect(msg.type).toBe("subscribed");
		expect(msg.channelId).toBe("ch_abc");
		expect(msg.channelName).toBe("My Channel");
		expect(msg.streamId).toBeUndefined();
	});

	it("subscribed message with stream has correct structure", () => {
		const msg: ControlMessage = {
			type: "subscribed",
			streamId: "stream_123",
			appName: "Safari",
		};

		expect(msg.type).toBe("subscribed");
		expect(msg.streamId).toBe("stream_123");
		expect(msg.appName).toBe("Safari");
	});

	it("stream_ended message has correct structure", () => {
		const msg: ControlMessage = {
			type: "stream_ended",
			streamId: "stream_456",
		};

		expect(msg.type).toBe("stream_ended");
		expect(msg.streamId).toBe("stream_456");
	});
});

describe("StreamInfo type", () => {
	it("represents a stream with all fields", () => {
		const stream: StreamInfo = {
			id: "stream_1",
			appName: "Firefox",
			appPid: 5678,
			clientCount: 3,
		};

		expect(stream.id).toBe("stream_1");
		expect(stream.appName).toBe("Firefox");
		expect(stream.appPid).toBe(5678);
		expect(stream.clientCount).toBe(3);
	});
});

describe("ChannelInfo type", () => {
	it("represents a channel with all fields", () => {
		const channel: ChannelInfo = {
			id: "ch_1",
			name: "Music",
			inputs: ["Spotify", "YouTube"],
			streamIds: ["stream_100", "stream_200"],
			listenerCount: 5,
		};

		expect(channel.id).toBe("ch_1");
		expect(channel.name).toBe("Music");
		expect(channel.inputs).toEqual(["Spotify", "YouTube"]);
		expect(channel.streamIds).toEqual(["stream_100", "stream_200"]);
		expect(channel.listenerCount).toBe(5);
	});

	it("represents an empty channel", () => {
		const channel: ChannelInfo = {
			id: "ch_empty",
			name: "Empty Channel",
			inputs: [],
			streamIds: [],
			listenerCount: 0,
		};

		expect(channel.inputs).toHaveLength(0);
		expect(channel.streamIds).toHaveLength(0);
		expect(channel.listenerCount).toBe(0);
	});
});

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
			type: "streams",
			streams: [],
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
		[
			"streams without arrays",
			'{"type":"streams","streams":null,"channels":[]}',
		],
		[
			"a bad server config",
			'{"type":"streams","streams":[],"channels":[],"config":{"sampleRate":"48k"}}',
		],
		["a stream end without an id", '{"type":"stream_ended"}'],
		[
			"a clock sync response with a string time",
			'{"type":"clock_sync_response","clientTimeMs":"1","serverTimeMs":2}',
		],
		[
			"a subscription with a numeric channel",
			'{"type":"subscribed","channelId":3}',
		],
	])("rejects %s", (_label, data) => {
		expect(parseControlMessage(data)).toBeNull();
	});
});
