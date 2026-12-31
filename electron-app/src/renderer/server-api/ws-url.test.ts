import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWsUrl } from "./ws-url";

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
});
