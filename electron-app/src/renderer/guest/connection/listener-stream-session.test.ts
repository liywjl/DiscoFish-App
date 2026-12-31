import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createReadyOpusDecoder,
	FakeStreamSocket,
	flushMicrotasks,
	opusPacket,
	pcmPacket,
	timelineMetadata,
} from "../../testing/fake-stream-socket";
import type { StreamEvent } from "./listener-stream-protocol";
import {
	CLOCK_SYNC_INTERVAL_MS,
	type ListenerStreamSessionOptions,
	openListenerStreamSession,
	SOCKET_CONNECT_TIMEOUT_MS,
	SOCKET_STALL_TIMEOUT_MS,
} from "./listener-stream-session";

function openSession(overrides: Partial<ListenerStreamSessionOptions> = {}) {
	const events: StreamEvent[] = [];
	let clock = 100;
	const session = openListenerStreamSession({
		url: "ws://host/api/stream-ws",
		emit: (event) => events.push(event),
		now: () => clock,
		createSocket: (url) => new FakeStreamSocket(url),
		createDecoder: createReadyOpusDecoder,
		...overrides,
	});
	const [socket] = FakeStreamSocket.instances;
	return {
		session,
		socket,
		events,
		advanceClock: (ms: number) => {
			clock += ms;
		},
	};
}

function audioEvents(events: StreamEvent[]) {
	return events.filter((event) => event.type === "audio");
}

describe("openListenerStreamSession", () => {
	beforeEach(() => {
		FakeStreamSocket.instances = [];
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("opens a binary socket and syncs the clock on open and on an interval", () => {
		vi.useFakeTimers();
		const { socket, events, advanceClock } = openSession();

		socket.open();
		advanceClock(CLOCK_SYNC_INTERVAL_MS);
		vi.advanceTimersByTime(CLOCK_SYNC_INTERVAL_MS);

		expect(socket.binaryType).toBe("arraybuffer");
		expect(events).toEqual([{ type: "open" }]);
		expect(socket.sentMessages()).toEqual([
			{ type: "clock_sync_request", clientTimeMs: 100 },
			{ type: "clock_sync_request", clientTimeMs: 2600 },
		]);
	});

	function passTime(advanceClock: (ms: number) => void, ms: number) {
		for (let elapsed = 0; elapsed < ms; elapsed += CLOCK_SYNC_INTERVAL_MS) {
			advanceClock(CLOCK_SYNC_INTERVAL_MS);
			vi.advanceTimersByTime(CLOCK_SYNC_INTERVAL_MS);
		}
	}

	it("gives up on an open socket that has gone silent", () => {
		vi.useFakeTimers();
		const { socket, events, advanceClock } = openSession();
		socket.open();

		passTime(advanceClock, SOCKET_STALL_TIMEOUT_MS + CLOCK_SYNC_INTERVAL_MS);

		expect(events).toContainEqual({ type: "closed", code: 4408 });
		expect(socket.close).toHaveBeenCalled();
	});

	it("gives a socket long enough to open through a slow tunnel", () => {
		vi.useFakeTimers();
		const { events, advanceClock } = openSession();

		passTime(advanceClock, 20_000);

		expect(events).toEqual([]);
	});

	it("gives up on a socket that never opens", () => {
		vi.useFakeTimers();
		const { events, advanceClock } = openSession();

		passTime(advanceClock, SOCKET_CONNECT_TIMEOUT_MS + CLOCK_SYNC_INTERVAL_MS);

		expect(events).toEqual([{ type: "closed", code: 4408 }]);
	});

	it("keeps a socket that goes on answering", () => {
		vi.useFakeTimers();
		const { socket, events, advanceClock } = openSession();
		socket.open();

		for (let beat = 0; beat < 20; beat++) {
			passTime(advanceClock, CLOCK_SYNC_INTERVAL_MS);
			socket.receiveJson({
				type: "clock_sync_response",
				clientTimeMs: 1,
				serverTimeMs: 1,
			});
		}

		expect(events).not.toContainEqual(
			expect.objectContaining({ type: "closed" }),
		);
	});

	it("stops watching once closed by its owner", () => {
		vi.useFakeTimers();
		const { session, events, advanceClock } = openSession();

		session.close();
		passTime(advanceClock, SOCKET_STALL_TIMEOUT_MS * 2);

		expect(events).toEqual([]);
	});

	it("stamps clock responses when they arrive", () => {
		const { socket, events } = openSession();
		socket.open();

		socket.receiveJson({
			type: "clock_sync_response",
			clientTimeMs: 90,
			serverTimeMs: 5000,
		});

		expect(events).toContainEqual({
			type: "clock_sample",
			sample: {
				clientSentAtMs: 90,
				clientReceivedAtMs: 100,
				serverTimeMs: 5000,
			},
		});
	});

	it("forwards valid control messages and warns about malformed ones", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { socket, events } = openSession();

		socket.receive("{not json");
		socket.receiveJson({ type: "debug_tone_ended" });

		expect(warn).toHaveBeenCalledOnce();
		expect(events).toEqual([
			{ type: "control", message: { type: "debug_tone_ended" } },
		]);
	});

	it("delivers pcm and legacy packets without decoding", () => {
		const { socket, events } = openSession();
		const legacy = new Float32Array([0.1, 0.2]).buffer;

		socket.receive(pcmPacket([0.5, -0.5]));
		socket.receive(legacy);

		const [pcm, raw] = audioEvents(events);
		expect(pcm).toMatchObject({
			metadata: timelineMetadata({ frameCount: 1 }),
		});
		expect(Array.from(new Float32Array(pcm.audio))).toEqual([0.5, -0.5]);
		expect(raw).toEqual({ type: "audio", audio: legacy });
	});

	it("drops invalid timeline packets instead of throwing", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { socket, events } = openSession();
		const corrupt = pcmPacket([0.5, -0.5]);
		new DataView(corrupt).setUint16(6, 0, true);

		socket.receive(corrupt);

		expect(warn).toHaveBeenCalledOnce();
		expect(events).toEqual([]);
	});

	it("decodes opus once subscribed to an opus timeline", async () => {
		const { socket, events } = openSession();

		socket.receive(opusPacket(3));
		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "red",
			codec: "opus",
		});
		socket.receive(opusPacket(7));
		await flushMicrotasks();

		const decoded = audioEvents(events);
		expect(decoded).toHaveLength(1);
		expect(Array.from(new Float32Array(decoded[0].audio))).toEqual([7, -7]);
		expect(decoded[0].metadata).toEqual(
			timelineMetadata({ codec: "opus", frameCount: 1 }),
		);
	});

	it("stops decoding when the subscription moves to pcm or is stopped", async () => {
		const { session, socket, events } = openSession();
		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "red",
			codec: "opus",
		});
		await flushMicrotasks();

		socket.receiveJson({
			type: "subscribed",
			channelId: "blue",
			channelName: "blue",
		});
		socket.receive(opusPacket(3));
		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "red",
			codec: "opus",
		});
		await flushMicrotasks();
		session.stopDecoding();
		socket.receive(opusPacket(5));

		expect(audioEvents(events)).toEqual([]);
	});

	it("reports codec failures", async () => {
		const { socket, events } = openSession({
			createDecoder: () => {
				throw new Error("WASM unavailable");
			},
		});

		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "red",
			codec: "opus",
		});
		await flushMicrotasks();

		expect(events).toContainEqual({
			type: "codec_failed",
			reason: "WASM unavailable",
		});
	});

	it("reports socket closes and errors", () => {
		vi.useFakeTimers();
		const { socket, events } = openSession();
		socket.open();

		socket.onerror?.(new Event("error"));
		socket.drop(1006);
		vi.advanceTimersByTime(CLOCK_SYNC_INTERVAL_MS);

		expect(events).toEqual([
			{ type: "open" },
			{ type: "error" },
			{ type: "closed", code: 1006 },
		]);
		expect(socket.send).toHaveBeenCalledOnce();
	});

	it("only sends while open", () => {
		const { session, socket } = openSession();

		session.send("early");
		socket.open();
		socket.send.mockClear();
		session.send("ready");

		expect(socket.send.mock.calls).toEqual([["ready"]]);
	});

	it("goes quiet when closed by its owner", () => {
		vi.useFakeTimers();
		const { session, socket, events } = openSession();
		socket.open();

		session.close();
		socket.drop(1000);
		vi.advanceTimersByTime(CLOCK_SYNC_INTERVAL_MS);

		expect(socket.close).toHaveBeenCalledOnce();
		expect(events).toEqual([{ type: "open" }]);
		expect(socket.send).toHaveBeenCalledOnce();
	});
});
