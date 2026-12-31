import { act, renderHook } from "@testing-library/react";
import {
	afterEach,
	assert,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	decodeTimelineAudioPacket,
	encodeTimelineAudioPacket,
} from "../../shared/timeline-protocol";
import {
	createReadyOpusDecoder,
	FakeStreamSocket,
	flushMicrotasks,
	opusPacket,
} from "../testing/fake-stream-socket";
import { InMemoryStreamWorker } from "../testing/in-memory-stream-worker";
import { addClockSample, useWebSocketStream } from "./useWebSocketStream";

describe("useWebSocketStream timeline packet parsing", () => {
	it("parses framed audio and preserves timeline metadata", () => {
		const encoded = encodeTimelineAudioPacket(
			{
				timelineId: "stream:one",
				timelineKind: "stream",
				firstFrameIndex: 480,
				frameCount: 2,
				sampleRate: 48000,
				channels: 2,
				serverTimeMs: 1000,
			},
			new Float32Array([0.1, 0.2, 0.3, 0.4]),
		);

		const packet = decodeTimelineAudioPacket(encoded);
		assert(packet, "Expected a timeline audio packet");

		expect(packet.metadata.timelineId).toBe("stream:one");
		expect(packet.metadata.firstFrameIndex).toBe(480);
		expect(new Float32Array(packet.audioData)).toHaveLength(4);
	});

	it("falls back for legacy raw audio packets", () => {
		const legacy = new Float32Array([0.1, 0.2, 0.3, 0.4]);

		expect(decodeTimelineAudioPacket(legacy.buffer)).toBe(null);
	});
});

describe("useWebSocketStream connection", () => {
	class FakeWebSocket {
		static readonly OPEN = 1;
		static instances: FakeWebSocket[] = [];
		readyState = FakeWebSocket.OPEN;
		binaryType = "blob";
		onopen: (() => void) | null = null;
		onmessage: ((event: { data: unknown }) => void) | null = null;
		onclose: ((event: { code: number }) => void) | null = null;
		onerror: (() => void) | null = null;
		send = vi.fn();
		close = vi.fn();

		constructor(readonly url: string) {
			FakeWebSocket.instances.push(this);
		}

		receive(data: unknown) {
			act(() => this.onmessage?.({ data }));
		}

		sentMessages() {
			return this.send.mock.calls.map(([payload]) => JSON.parse(payload));
		}
	}

	function connect() {
		const hook = renderHook(() =>
			useWebSocketStream({ wsUrl: "ws://host/api/stream-ws" }),
		);
		const [socket] = FakeWebSocket.instances;
		act(() => socket.onopen?.());
		socket.send.mockClear();
		return { ...hook, socket };
	}

	beforeEach(() => {
		FakeWebSocket.instances = [];
		vi.stubGlobal("WebSocket", FakeWebSocket);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("keeps the host's theme setting through a reconnect, so the display doesn't flash", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		socket.receive(
			JSON.stringify({ type: "listener_settings", animatedThemes: true }),
		);

		act(() => socket.onclose?.({ code: 1006 }));

		expect(result.current.animatedThemes).toBe(true);
	});

	it("ignores malformed control messages and keeps handling valid ones", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { result, socket } = connect();

		socket.receive("{not json");
		socket.receive(JSON.stringify({ type: "streams", streams: null }));
		socket.receive(
			JSON.stringify({
				type: "streams",
				streams: [{ id: "s1", appName: "Chrome", appPid: 1, clientCount: 0 }],
				channels: [],
				config: { sampleRate: 44100, channels: 2 },
			}),
		);

		expect(warn).toHaveBeenCalledTimes(2);
		expect(result.current.streams).toHaveLength(1);
		expect(result.current.config.sampleRate).toBe(44100);
	});

	it("unsubscribes from the current channel before switching", () => {
		const { result, socket } = connect();

		act(() => result.current.subscribeToChannel("red"));
		socket.receive(
			JSON.stringify({
				type: "subscribed",
				channelId: "red",
				channelName: "Red",
			}),
		);
		act(() => result.current.subscribeToDebugTone({ frequencyHz: 880 }));

		expect(socket.sentMessages()).toEqual([
			{ type: "subscribe", channelId: "red", codecs: ["opus", "pcm"] },
			{ type: "unsubscribe" },
			{
				type: "subscribe_debug_tone",
				frequencyHz: 880,
				gain: 0.12,
				durationMs: 3000,
			},
		]);
	});

	it("knows the channel it most recently asked to join, before the host answers", () => {
		const { result } = connect();

		act(() => result.current.subscribeToChannel("red"));

		expect(result.current.isSubscribeTarget({ channelId: "red" })).toBe(true);
		expect(result.current.isSubscribeTarget({ channelId: "blue" })).toBe(false);
		expect(result.current.isSubscribeTarget({ streamId: "red" })).toBe(false);
	});

	it("delivers audio to the registered handler once subscribed", () => {
		const { result, socket } = connect();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));

		act(() => result.current.subscribe("s1"));
		const droppedWhileSwitching = new Float32Array(4).buffer;
		socket.receive(droppedWhileSwitching);
		socket.receive(JSON.stringify({ type: "subscribed", streamId: "s1" }));
		const delivered = new Float32Array(4).buffer;
		socket.receive(delivered);

		expect(onAudioData).toHaveBeenCalledOnce();
		expect(onAudioData).toHaveBeenCalledWith(delivered, undefined);
	});

	it("shows the subscribed channel as playing", () => {
		const { result, socket } = connect();

		socket.receive(
			JSON.stringify({
				type: "subscribed",
				channelId: "red",
				channelName: "Red",
			}),
		);

		expect(result.current.status).toBe("playing");
		expect(result.current.statusText).toBe("Playing: Red");
		expect(result.current.currentChannelId).toBe("red");
		expect(result.current.currentStreamId).toBeNull();
	});

	it("only ends the stream that is currently playing", () => {
		const { result, socket } = connect();
		socket.receive(
			JSON.stringify({ type: "subscribed", streamId: "s1", appName: "Music" }),
		);

		socket.receive(JSON.stringify({ type: "stream_ended", streamId: "s2" }));
		expect(result.current.currentStreamId).toBe("s1");

		socket.receive(JSON.stringify({ type: "stream_ended", streamId: "s1" }));
		expect(result.current.currentStreamId).toBeNull();
		expect(result.current.status).toBe("connected");
	});

	it("does not resubscribe to a stream that has ended after reconnecting", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		act(() => result.current.subscribe("stream_1"));
		socket.receive(
			JSON.stringify({
				type: "subscribed",
				streamId: "stream_1",
				codec: "pcm",
			}),
		);
		socket.receive(
			JSON.stringify({ type: "stream_ended", streamId: "stream_1" }),
		);

		act(() => socket.onclose?.({ code: 1006 }));
		act(() => vi.advanceTimersByTime(1000));
		const reconnected = FakeWebSocket.instances[1];
		act(() => reconnected.onopen?.());

		const subscribes = reconnected
			.sentMessages()
			.filter((message) => message.type === "subscribe");
		expect(subscribes).toEqual([]);
	});

	it("estimates the server clock from sync responses", () => {
		vi.spyOn(performance, "now").mockReturnValue(110);
		const { result, socket } = connect();

		socket.receive(
			JSON.stringify({
				type: "clock_sync_response",
				clientTimeMs: 100,
				serverTimeMs: 5105,
			}),
		);

		expect(result.current.clockEstimate).toEqual({
			serverOffsetMs: 5000,
			rttMs: 10,
			clientMidpointMs: 105,
		});
	});

	function timelineAudio(serverTimeMs: number) {
		return encodeTimelineAudioPacket(
			{
				timelineId: "red",
				timelineKind: "channel",
				firstFrameIndex: 0,
				frameCount: 2,
				sampleRate: 48000,
				channels: 2,
				serverTimeMs,
			},
			new Float32Array(4),
		);
	}

	function listenWithSyncedClock() {
		vi.useFakeTimers();
		vi.spyOn(performance, "now").mockImplementation(() => Date.now());
		const connection = connect();
		const { socket } = connection;
		const clientTimeMs = Date.now();
		socket.receive(
			JSON.stringify({
				type: "clock_sync_response",
				clientTimeMs,
				serverTimeMs: clientTimeMs,
			}),
		);
		act(() => connection.result.current.setOnAudioData(vi.fn()));
		act(() => connection.result.current.subscribeToChannel("red"));
		socket.receive(
			JSON.stringify({ type: "subscribed", channelId: "red", codec: "pcm" }),
		);
		return connection;
	}

	it("reconnects when audio keeps arriving too late to play", () => {
		const { socket } = listenWithSyncedClock();
		const backlogMs = 10_000;

		for (let tick = 0; tick < 70; tick++) {
			act(() => vi.advanceTimersByTime(100));
			socket.receive(timelineAudio(Date.now() - backlogMs));
		}
		act(() => vi.advanceTimersByTime(1000));

		expect(socket.close).toHaveBeenCalled();
		expect(FakeWebSocket.instances).toHaveLength(2);
	});

	it("stays connected when audio is on time", () => {
		const { socket } = listenWithSyncedClock();

		for (let tick = 0; tick < 70; tick++) {
			act(() => vi.advanceTimersByTime(100));
			socket.receive(timelineAudio(Date.now() - 50));
		}

		expect(socket.close).not.toHaveBeenCalled();
	});

	it("stays connected through a short burst of late audio", () => {
		const { socket } = listenWithSyncedClock();

		for (let tick = 0; tick < 20; tick++) {
			act(() => vi.advanceTimersByTime(100));
			socket.receive(timelineAudio(Date.now() - 3000));
		}
		for (let tick = 0; tick < 70; tick++) {
			act(() => vi.advanceTimersByTime(100));
			socket.receive(timelineAudio(Date.now() - 50));
		}

		expect(socket.close).not.toHaveBeenCalled();
	});

	it("accepts audio again when a subscribe is never acknowledged", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));

		act(() => result.current.subscribeToChannel("missing"));
		socket.receive(new Float32Array(4).buffer);
		act(() => vi.advanceTimersByTime(3000));
		const delivered = new Float32Array(4).buffer;
		socket.receive(delivered);

		expect(onAudioData).toHaveBeenCalledOnce();
		expect(onAudioData).toHaveBeenCalledWith(delivered, undefined);
	});

	function serverError(code: string) {
		return JSON.stringify({ type: "server_error", code, message: "Server" });
	}

	it("clears the channel and records the loss when the host removes it", () => {
		const { result, socket } = connect();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));
		act(() => result.current.subscribeToChannel("red"));
		socket.receive(
			JSON.stringify({
				type: "subscribed",
				channelId: "red",
				channelName: "Red",
			}),
		);

		socket.receive(serverError("channel_removed"));

		expect(result.current.currentChannelId).toBeNull();
		expect(result.current.subscriptionLoss).toBe("channel_removed");
		expect(result.current.status).toBe("connected");
		socket.receive(new Float32Array(4).buffer);
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("keeps the channel just picked when the previous one is removed", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("red"));
		socket.receive(JSON.stringify({ type: "subscribed", channelId: "red" }));

		act(() => result.current.subscribeToChannel("blue"));
		socket.receive(
			JSON.stringify({
				type: "server_error",
				code: "channel_removed",
				message: "Server",
				channelId: "red",
			}),
		);

		expect(result.current.subscriptionLoss).toBeNull();
		act(() => socket.onclose?.({ code: 1006 }));
		act(() => vi.advanceTimersByTime(1000));
		const reconnected = FakeWebSocket.instances[1];
		act(() => reconnected.onopen?.());
		expect(reconnected.sentMessages()).toContainEqual(
			expect.objectContaining({ type: "subscribe", channelId: "blue" }),
		);
	});

	it("ignores a refusal of a channel the listener has since left", () => {
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("red"));
		act(() => result.current.subscribeToChannel("blue"));

		socket.receive(
			JSON.stringify({
				type: "server_error",
				code: "subscription_unavailable",
				message: "Server",
				channelId: "red",
			}),
		);

		expect(result.current.subscriptionLoss).toBeNull();
		expect(result.current.isSubscribeTarget({ channelId: "blue" })).toBe(true);
	});

	it("stays on the channel just picked when the previous one answers late", () => {
		const { result, socket } = connect();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));
		act(() => result.current.subscribeToChannel("red"));
		act(() => result.current.subscribeToChannel("blue"));

		socket.receive(JSON.stringify({ type: "subscribed", channelId: "red" }));
		socket.receive(new Float32Array(4).buffer);

		expect(result.current.currentChannelId).toBeNull();
		expect(onAudioData).not.toHaveBeenCalled();

		socket.receive(JSON.stringify({ type: "subscribed", channelId: "blue" }));
		socket.receive(new Float32Array(4).buffer);

		expect(result.current.currentChannelId).toBe("blue");
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("records the loss when the host names the channel being played", () => {
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("red"));

		socket.receive(
			JSON.stringify({
				type: "server_error",
				code: "channel_removed",
				message: "Server",
				channelId: "red",
			}),
		);

		expect(result.current.subscriptionLoss).toBe("channel_removed");
	});

	it("does not resubscribe to a removed channel after reconnecting", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("red"));
		socket.receive(serverError("channel_removed"));

		act(() => socket.onclose?.({ code: 1006 }));
		act(() => vi.advanceTimersByTime(1000));
		const reconnected = FakeWebSocket.instances[1];
		act(() => reconnected.onopen?.());

		const subscribes = reconnected
			.sentMessages()
			.filter((message) => message.type === "subscribe");
		expect(subscribes).toEqual([]);
		expect(result.current.subscriptionLoss).toBe("channel_removed");
	});

	it("joins the channel picked while reconnecting", () => {
		vi.useFakeTimers();
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("red"));
		socket.receive(
			JSON.stringify({ type: "subscribed", channelId: "red", codec: "pcm" }),
		);

		socket.readyState = 3;
		act(() => socket.onclose?.({ code: 1006 }));
		act(() => result.current.subscribeToChannel("blue"));
		act(() => vi.advanceTimersByTime(1000));
		const replacement = FakeWebSocket.instances[1];
		act(() => replacement.onopen?.());

		const subscribes = replacement
			.sentMessages()
			.filter((message) => message.type === "subscribe");
		expect(subscribes).toEqual([
			expect.objectContaining({ channelId: "blue" }),
		]);
	});

	it("keeps the listener on the list when a subscribe target is unavailable", () => {
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("missing"));

		socket.receive(serverError("subscription_unavailable"));

		expect(result.current.subscriptionLoss).toBe("subscription_unavailable");
		expect(result.current.currentChannelId).toBeNull();
		expect(result.current.statusText).toBe("Connected");
	});

	function reconnectToRestartedHost(socket: FakeWebSocket) {
		act(() => socket.onclose?.({ code: 1006 }));
		act(() => vi.advanceTimersByTime(1000));
		const reconnected = FakeWebSocket.instances[1];
		act(() => reconnected.onopen?.());
		reconnected.receive(serverError("subscription_unavailable"));
		reconnected.send.mockClear();
		return reconnected;
	}

	function waitOutChannelGrace(socket: FakeWebSocket) {
		for (let elapsedMs = 0; elapsedMs < 15000; elapsedMs += 2500) {
			act(() => vi.advanceTimersByTime(2500));
			socket.receive(
				JSON.stringify({
					type: "clock_sync_response",
					clientTimeMs: 0,
					serverTimeMs: 0,
				}),
			);
		}
	}

	function subscribedAndListening(channelId: string) {
		const connection = connect();
		act(() => connection.result.current.subscribeToChannel(channelId));
		connection.socket.receive(
			JSON.stringify({ type: "subscribed", channelId, channelName: channelId }),
		);
		return connection;
	}

	it("stays connecting until a reconnect's resubscribe is answered", () => {
		vi.useFakeTimers();
		const { result, socket } = subscribedAndListening("red");

		act(() => socket.onclose?.({ code: 1006 }));
		act(() => vi.advanceTimersByTime(1000));
		const reconnected = FakeWebSocket.instances[1];
		act(() => reconnected.onopen?.());

		expect(result.current.status).toBe("connecting");
		reconnected.receive(
			JSON.stringify({
				type: "subscribed",
				channelId: "red",
				channelName: "Red",
			}),
		);
		expect(result.current.status).toBe("playing");
	});

	it("waits for its channel when a restarted host hasn't restored it yet", () => {
		vi.useFakeTimers();
		const { result, socket } = subscribedAndListening("red");

		const reconnected = reconnectToRestartedHost(socket);

		expect(result.current.subscriptionLoss).toBeNull();
		expect(result.current.status).toBe("connecting");
		expect(result.current.statusText).toContain("Waiting for the channel");
		reconnected.receive(
			JSON.stringify({
				type: "streams",
				streams: [],
				channels: [{ id: "red", name: "Red", inputs: [], streamIds: [] }],
			}),
		);
		expect(reconnected.sentMessages()).toContainEqual(
			expect.objectContaining({ type: "subscribe", channelId: "red" }),
		);
	});

	it("reports the loss if the channel doesn't come back", () => {
		vi.useFakeTimers();
		const { result, socket } = subscribedAndListening("red");

		waitOutChannelGrace(reconnectToRestartedHost(socket));

		expect(result.current.subscriptionLoss).toBe("subscription_unavailable");
		expect(result.current.currentChannelId).toBeNull();
	});

	it("stops waiting once the listener picks another channel", () => {
		vi.useFakeTimers();
		const { result, socket } = subscribedAndListening("red");
		const reconnected = reconnectToRestartedHost(socket);

		act(() => result.current.subscribeToChannel("blue"));
		waitOutChannelGrace(reconnected);

		expect(result.current.subscriptionLoss).toBeNull();
		reconnected.receive(
			JSON.stringify({
				type: "streams",
				streams: [],
				channels: [{ id: "red", name: "Red", inputs: [], streamIds: [] }],
			}),
		);
		expect(reconnected.sentMessages()).not.toContainEqual(
			expect.objectContaining({ type: "subscribe", channelId: "red" }),
		);
	});

	it("forgets the loss once the listener picks another channel", () => {
		const { result, socket } = connect();
		act(() => result.current.subscribeToChannel("missing"));
		socket.receive(serverError("subscription_unavailable"));

		act(() => result.current.subscribeToChannel("red"));

		expect(result.current.subscriptionLoss).toBeNull();
	});

	it("leaves the subscription alone for unrelated server errors", () => {
		const { result, socket } = connect();
		socket.receive(
			JSON.stringify({
				type: "subscribed",
				channelId: "red",
				channelName: "Red",
			}),
		);

		socket.receive(serverError("capture_failed"));

		expect(result.current.currentChannelId).toBe("red");
		expect(result.current.subscriptionLoss).toBeNull();
	});

	it("accepts audio again when the server reports an error during a switch", () => {
		const { result, socket } = connect();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));

		act(() => result.current.subscribeToChannel("red"));
		socket.receive(
			JSON.stringify({
				type: "server_error",
				code: "capture_failed",
				message: "Capture failed",
			}),
		);
		const delivered = new Float32Array(4).buffer;
		socket.receive(delivered);

		expect(onAudioData).toHaveBeenCalledWith(delivered, undefined);
	});
});

describe("useWebSocketStream over the decode worker", () => {
	const workers: InMemoryStreamWorker[] = [];

	function latestSocket() {
		return FakeStreamSocket.instances[FakeStreamSocket.instances.length - 1];
	}

	function connectThroughWorker() {
		const hook = renderHook(() =>
			useWebSocketStream({ wsUrl: "ws://host/api/stream-ws" }),
		);
		const socket = latestSocket();
		act(() => socket.open());
		socket.send.mockClear();
		return { ...hook, socket };
	}

	beforeEach(() => {
		workers.length = 0;
		FakeStreamSocket.instances = [];
		InMemoryStreamWorker.createDecoder = createReadyOpusDecoder;
		vi.stubGlobal("WebSocket", FakeStreamSocket);
		vi.stubGlobal(
			"Worker",
			class extends InMemoryStreamWorker {
				constructor() {
					super();
					workers.push(this);
				}
			},
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("delivers worker-decoded opus with its timeline metadata", async () => {
		const { result, socket } = connectThroughWorker();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));

		act(() => result.current.subscribeToChannel("red"));
		act(() =>
			socket.receiveJson({
				type: "subscribed",
				channelId: "red",
				codec: "opus",
			}),
		);
		socket.receive(opusPacket(6));
		await act(flushMicrotasks);

		expect(workers).toHaveLength(1);
		expect(socket.sentMessages()).toEqual([
			{ type: "subscribe", channelId: "red", codecs: ["opus", "pcm"] },
		]);
		const [[audio, metadata]] = onAudioData.mock.calls;
		expect(Array.from(new Float32Array(audio))).toEqual([6, -6]);
		expect(metadata).toMatchObject({
			timelineId: "channel:red",
			frameCount: 1,
		});
	});

	it("estimates the server clock from worker-stamped samples", () => {
		vi.spyOn(performance, "now").mockReturnValue(110);
		const { result, socket } = connectThroughWorker();

		act(() =>
			socket.receiveJson({
				type: "clock_sync_response",
				clientTimeMs: 100,
				serverTimeMs: 5105,
			}),
		);

		expect(result.current.clockEstimate).toEqual({
			serverOffsetMs: 5000,
			rttMs: 10,
			clientMidpointMs: 105,
		});
	});

	it("keeps one socket when the worker crashes during the reconnect wait", () => {
		vi.useFakeTimers();
		const { result, socket } = connectThroughWorker();
		const onAudioData = vi.fn();
		act(() => result.current.setOnAudioData(onAudioData));
		act(() => result.current.subscribeToChannel("red"));

		act(() => socket.drop(1006));
		act(() => workers[0].fail());
		const fallback = latestSocket();
		act(() => fallback.open());
		act(() => {
			vi.advanceTimersByTime(1000);
		});
		const reconnected = latestSocket();
		act(() => reconnected.open());
		const subscribed = {
			type: "subscribed",
			channelId: "red",
			channelName: "Red",
			codec: "pcm",
		};
		for (const open of [fallback, reconnected]) {
			act(() => open.receiveJson(subscribed));
			act(() => open.receive(new Float32Array(4).buffer));
		}
		vi.useRealTimers();

		expect(onAudioData).toHaveBeenCalledTimes(1);
	});

	it("resubscribes with opus on the main thread when the worker cannot decode", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		InMemoryStreamWorker.createDecoder = () => {
			throw new Error("WASM unavailable");
		};
		const { result, socket } = connectThroughWorker();

		act(() => result.current.subscribeToChannel("red"));
		act(() =>
			socket.receiveJson({
				type: "subscribed",
				channelId: "red",
				codec: "opus",
			}),
		);
		const mainThreadSocket = latestSocket();
		act(() => mainThreadSocket.open());

		expect(workers[0].terminate).toHaveBeenCalledOnce();
		expect(mainThreadSocket).not.toBe(socket);
		expect(mainThreadSocket.sentMessages()).toContainEqual({
			type: "subscribe",
			channelId: "red",
			codecs: ["opus", "pcm"],
		});
	});

	it("stays connected when the worker fails to load", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { result } = connectThroughWorker();

		act(() => workers[0].fail());
		act(() => latestSocket().open());

		expect(FakeStreamSocket.instances).toHaveLength(2);
		expect(result.current.status).toBe("connected");
	});
});

describe("addClockSample", () => {
	it("keeps the newest sixteen samples", () => {
		let samples: Parameters<typeof addClockSample>[0] = [];
		for (let index = 0; index < 20; index++) {
			samples = addClockSample(samples, {
				clientSentAtMs: index,
				clientReceivedAtMs: index + 1,
				serverTimeMs: index,
			});
		}

		expect(samples).toHaveLength(16);
		expect(samples[0].clientSentAtMs).toBe(4);
		expect(samples[15].clientSentAtMs).toBe(19);
	});
});
