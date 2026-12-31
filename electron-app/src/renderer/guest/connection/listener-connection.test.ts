import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeTimelineAudioPacket } from "../../../shared/timeline-protocol";
import {
	createReadyOpusDecoder,
	FakeStreamSocket,
	flushMicrotasks,
	opusPacket,
	timelineMetadata,
} from "../../testing/fake-stream-socket";
import { InMemoryStreamWorker } from "../../testing/in-memory-stream-worker";
import {
	createListenerConnection,
	type ListenerConnection,
} from "./listener-connection";
import { createMainThreadTransport } from "./listener-stream-transport";

const URL = "ws://host/api/stream-ws";
const RECONNECT_MS = 1000;
const redRoom = {
	id: "red",
	name: "Red",
	inputs: [],
	streamIds: [],
	listenerCount: 0,
};

let connection: ListenerConnection;

function latestSocket() {
	return FakeStreamSocket.instances[FakeStreamSocket.instances.length - 1];
}

function openSocket(socket: FakeStreamSocket) {
	socket.open();
	socket.send.mockClear();
	return socket;
}

function connect() {
	connection = createListenerConnection(URL, () =>
		createMainThreadTransport({
			createSocket: (url) => new FakeStreamSocket(url),
			createDecoder: createReadyOpusDecoder,
		}),
	);
	connection.open();
	return openSocket(latestSocket());
}

function confirm(socket: FakeStreamSocket, channelId: string) {
	socket.receiveJson({
		type: "subscribed",
		channelId,
		channelName: channelId === "red" ? "Red" : "Blue",
		codec: "pcm",
	});
}

function listenTo(channelId: string) {
	const socket = connect();
	connection.joinChannel(channelId);
	confirm(socket, channelId);
	return socket;
}

function refuse(socket: FakeStreamSocket, code: string, channelId?: string) {
	socket.receiveJson({
		type: "server_error",
		code,
		message: "Server",
		channelId,
	});
}

function dropAndReconnect(socket: FakeStreamSocket) {
	socket.drop(1006);
	vi.advanceTimersByTime(RECONNECT_MS);
	const reconnected = latestSocket();
	reconnected.open();
	return reconnected;
}

function requestsOf(socket: FakeStreamSocket) {
	return socket
		.sentMessages()
		.filter((message) => message.type !== "clock_sync_request");
}

function recordAudio() {
	const onAudioData = vi.fn();
	connection.setOnAudioData(onAudioData);
	return onAudioData;
}

function pcm() {
	return new Float32Array(4).buffer;
}

beforeEach(() => {
	vi.useFakeTimers();
	FakeStreamSocket.instances = [];
});

afterEach(() => {
	connection.close();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("joining a channel", () => {
	it("asks for the channel and shows it once the host confirms", () => {
		const socket = connect();

		connection.joinChannel("red");

		expect(requestsOf(socket)).toEqual([
			{ type: "subscribe", channelId: "red", codecs: ["opus", "pcm"] },
		]);
		expect(connection.snapshot()).toMatchObject({
			status: "connected",
			chosenChannelId: "red",
			currentChannelId: null,
		});

		confirm(socket, "red");

		expect(connection.snapshot()).toMatchObject({
			status: "playing",
			statusText: "Playing: Red",
			currentChannelId: "red",
		});
	});

	it("drops audio until the host confirms", () => {
		const socket = connect();
		const onAudioData = recordAudio();

		connection.joinChannel("red");
		socket.receive(pcm());
		expect(onAudioData).not.toHaveBeenCalled();

		confirm(socket, "red");
		socket.receive(pcm());
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("keeps showing the playing channel while a switch is unanswered", () => {
		listenTo("red");

		connection.joinChannel("blue");

		expect(connection.snapshot()).toMatchObject({
			status: "playing",
			statusText: "Playing: Red",
			chosenChannelId: "blue",
			currentChannelId: "red",
		});
	});

	it("ignores a late answer from the channel picked before", () => {
		const socket = connect();
		const onAudioData = recordAudio();
		connection.joinChannel("red");
		connection.joinChannel("blue");

		confirm(socket, "red");
		socket.receive(pcm());

		expect(connection.snapshot().currentChannelId).toBeNull();
		expect(onAudioData).not.toHaveBeenCalled();

		confirm(socket, "blue");
		socket.receive(pcm());

		expect(connection.snapshot().currentChannelId).toBe("blue");
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("stops the audio when the listener leaves", () => {
		const socket = listenTo("red");
		const onAudioData = recordAudio();

		connection.leave();
		socket.receive(pcm());

		expect(requestsOf(socket)).toContainEqual({ type: "unsubscribe" });
		expect(connection.snapshot()).toMatchObject({
			status: "connected",
			chosenChannelId: null,
			currentChannelId: null,
		});
		expect(onAudioData).not.toHaveBeenCalled();
	});
});

describe("losing a channel", () => {
	it("records the loss when the host removes the playing channel", () => {
		const socket = listenTo("red");
		const onAudioData = recordAudio();

		refuse(socket, "channel_removed", "red");
		socket.receive(pcm());

		expect(connection.snapshot()).toMatchObject({
			status: "connected",
			chosenChannelId: null,
			currentChannelId: null,
			subscriptionLoss: "channel_removed",
		});
		expect(onAudioData).not.toHaveBeenCalled();
	});

	it("records the loss when the chosen channel is unavailable", () => {
		const socket = connect();
		connection.joinChannel("red");

		refuse(socket, "subscription_unavailable", "red");

		expect(connection.snapshot()).toMatchObject({
			statusText: "Connected",
			chosenChannelId: null,
			subscriptionLoss: "subscription_unavailable",
		});
	});

	it("forgets the loss once the listener picks another channel", () => {
		const socket = connect();
		connection.joinChannel("red");
		refuse(socket, "subscription_unavailable", "red");

		connection.joinChannel("blue");

		expect(connection.snapshot().subscriptionLoss).toBeNull();
	});

	it("keeps the channel just picked when the previous one is removed", () => {
		const socket = listenTo("red");
		connection.joinChannel("blue");

		refuse(socket, "channel_removed", "red");

		expect(connection.snapshot()).toMatchObject({
			chosenChannelId: "blue",
			subscriptionLoss: null,
		});
	});

	it("keeps playing through unrelated host errors", () => {
		const socket = listenTo("red");
		const onAudioData = recordAudio();

		refuse(socket, "capture_failed");
		socket.receive(pcm());

		expect(connection.snapshot()).toMatchObject({
			currentChannelId: "red",
			subscriptionLoss: null,
		});
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("does not rejoin a removed channel after reconnecting", () => {
		const socket = listenTo("red");
		refuse(socket, "channel_removed", "red");

		const reconnected = dropAndReconnect(socket);

		expect(requestsOf(reconnected)).toEqual([]);
		expect(connection.snapshot().subscriptionLoss).toBe("channel_removed");
	});
});

describe("reconnecting", () => {
	it("rejoins its channel and stays connecting until the host answers", () => {
		const socket = listenTo("red");

		socket.drop(1006);
		expect(connection.snapshot()).toMatchObject({
			status: "connecting",
			statusText: "Disconnected — reconnecting...",
			currentChannelId: "red",
		});
		vi.advanceTimersByTime(RECONNECT_MS);
		const reconnected = latestSocket();
		reconnected.open();

		expect(requestsOf(reconnected)).toEqual([
			{ type: "subscribe", channelId: "red", codecs: ["opus", "pcm"] },
		]);
		expect(connection.snapshot().status).toBe("connecting");

		confirm(reconnected, "red");
		expect(connection.snapshot().status).toBe("playing");
	});

	it("joins the channel picked while offline", () => {
		const socket = listenTo("red");
		socket.drop(1006);

		connection.joinChannel("blue");
		vi.advanceTimersByTime(RECONNECT_MS);
		const reconnected = latestSocket();
		reconnected.open();

		expect(requestsOf(reconnected)).toEqual([
			expect.objectContaining({ type: "subscribe", channelId: "blue" }),
		]);
	});

	it("keeps the host's theme setting, so the display doesn't flash", () => {
		const socket = connect();
		socket.receiveJson({ type: "listener_settings", animatedThemes: true });

		socket.drop(1006);

		expect(connection.snapshot().animatedThemes).toBe(true);
	});

	it("stops for good once closed", () => {
		const socket = listenTo("red");
		socket.drop(1006);

		connection.close();
		vi.advanceTimersByTime(RECONNECT_MS);

		expect(FakeStreamSocket.instances).toHaveLength(1);
	});

	it("connects again when reopened", () => {
		connect();
		connection.close();

		connection.open();
		latestSocket().open();

		expect(FakeStreamSocket.instances).toHaveLength(2);
		expect(connection.snapshot().status).toBe("connected");
	});
});

describe("a restarted host", () => {
	function reconnectBeforeRestore(socket: FakeStreamSocket) {
		const reconnected = dropAndReconnect(socket);
		refuse(reconnected, "subscription_unavailable", "red");
		reconnected.send.mockClear();
		return reconnected;
	}

	function waitOutChannelGrace(socket: FakeStreamSocket) {
		for (let elapsedMs = 0; elapsedMs < 15_000; elapsedMs += 2500) {
			vi.advanceTimersByTime(2500);
			socket.receiveJson({
				type: "clock_sync_response",
				clientTimeMs: 0,
				serverTimeMs: 0,
			});
		}
	}

	it("rejoins once the host has restored the channel", () => {
		const reconnected = reconnectBeforeRestore(listenTo("red"));

		expect(connection.snapshot()).toMatchObject({
			status: "connecting",
			statusText: "Waiting for the channel to come back...",
			subscriptionLoss: null,
		});
		reconnected.receiveJson({ type: "channels", channels: [redRoom] });

		expect(requestsOf(reconnected)).toEqual([
			expect.objectContaining({ type: "subscribe", channelId: "red" }),
		]);
	});

	it("reports the loss if the channel doesn't come back", () => {
		waitOutChannelGrace(reconnectBeforeRestore(listenTo("red")));

		expect(connection.snapshot()).toMatchObject({
			currentChannelId: null,
			subscriptionLoss: "subscription_unavailable",
		});
	});

	it("stops waiting once the listener picks another channel", () => {
		const reconnected = reconnectBeforeRestore(listenTo("red"));

		connection.joinChannel("blue");
		confirm(reconnected, "blue");
		waitOutChannelGrace(reconnected);
		reconnected.receiveJson({ type: "channels", channels: [redRoom] });

		expect(connection.snapshot()).toMatchObject({
			currentChannelId: "blue",
			subscriptionLoss: null,
		});
		expect(requestsOf(reconnected)).not.toContainEqual(
			expect.objectContaining({ type: "subscribe", channelId: "red" }),
		);
	});
});

describe("test tones", () => {
	it("plays a tone in place of the channel and goes quiet when it ends", () => {
		const socket = listenTo("red");
		const onAudioData = recordAudio();

		connection.playDebugTone({ frequencyHz: 880 });
		expect(requestsOf(socket)).toContainEqual({
			type: "subscribe_debug_tone",
			frequencyHz: 880,
			gain: 0.12,
			durationMs: 3000,
		});
		socket.receiveJson({ type: "debug_tone_started", label: "Debug tone" });
		socket.receive(pcm());
		expect(connection.snapshot()).toMatchObject({
			statusText: "Playing: Debug tone",
			currentChannelId: null,
		});
		expect(onAudioData).toHaveBeenCalledOnce();

		socket.receiveJson({ type: "debug_tone_ended" });
		expect(connection.snapshot().status).toBe("connected");
	});

	it("keeps the channel picked after a tone when the tone's messages come late", () => {
		const socket = connect();
		connection.playDebugTone();
		connection.joinChannel("red");
		confirm(socket, "red");

		socket.receiveJson({ type: "debug_tone_started", label: "Debug tone" });
		socket.receiveJson({ type: "debug_tone_ended" });

		expect(connection.snapshot()).toMatchObject({
			statusText: "Playing: Red",
			currentChannelId: "red",
		});
	});

	it("plays a second tone asked for just as the first ends", () => {
		const socket = connect();
		const onAudioData = recordAudio();
		connection.playDebugTone();
		socket.receiveJson({ type: "debug_tone_started", label: "First" });

		connection.playDebugTone();
		socket.receiveJson({ type: "debug_tone_ended" });
		socket.receiveJson({ type: "debug_tone_started", label: "Second" });
		socket.receive(pcm());

		expect(connection.snapshot().statusText).toBe("Playing: Second");
		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("reports a tone the host is too busy to play", () => {
		const socket = connect();
		connection.playDebugTone();

		refuse(socket, "subscription_unavailable");

		expect(connection.snapshot().subscriptionLoss).toBe(
			"subscription_unavailable",
		);
	});
});

describe("host messages", () => {
	it("ignores malformed messages and keeps handling valid ones", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const socket = connect();

		socket.receive("{not json");
		socket.receiveJson({ type: "channels", channels: null });
		socket.receiveJson({
			type: "channels",
			channels: [redRoom],
			config: { sampleRate: 44100, channels: 2 },
		});

		expect(warn).toHaveBeenCalledTimes(2);
		expect(connection.snapshot()).toMatchObject({
			channels: [redRoom],
			config: { sampleRate: 44100, channels: 2 },
		});
	});

	it("estimates the host's clock, and starts over after a disconnect", () => {
		vi.spyOn(performance, "now").mockReturnValue(110);
		const socket = connect();

		socket.receiveJson({
			type: "clock_sync_response",
			clientTimeMs: 100,
			serverTimeMs: 5105,
		});
		expect(connection.snapshot().clockEstimate).toEqual({
			serverOffsetMs: 5000,
			rttMs: 10,
			clientMidpointMs: 105,
		});

		socket.drop(1006);
		expect(connection.snapshot().clockEstimate).toBeNull();
	});

	it("tells subscribers when something changes, until they unsubscribe", () => {
		const socket = connect();
		const onChange = vi.fn();
		const unsubscribe = connection.subscribe(onChange);

		socket.receiveJson({ type: "channels", channels: [redRoom] });
		expect(onChange).toHaveBeenCalledOnce();

		unsubscribe();
		socket.receiveJson({ type: "channels", channels: [] });
		expect(onChange).toHaveBeenCalledOnce();
	});
});

describe("audio that arrives late", () => {
	function audioSentAt(serverTimeMs: number) {
		return encodeTimelineAudioPacket(
			timelineMetadata({ serverTimeMs }),
			new Float32Array(4),
		);
	}

	function listenWithSyncedClock() {
		vi.spyOn(performance, "now").mockImplementation(() => Date.now());
		const socket = listenTo("red");
		socket.receiveJson({
			type: "clock_sync_response",
			clientTimeMs: Date.now(),
			serverTimeMs: Date.now(),
		});
		return socket;
	}

	function receiveDelayedAudio(
		socket: FakeStreamSocket,
		delayMs: number,
		packets: number,
	) {
		for (let packet = 0; packet < packets; packet++) {
			vi.advanceTimersByTime(100);
			socket.receive(audioSentAt(Date.now() - delayMs));
		}
	}

	it("reconnects when it keeps arriving too late to play", () => {
		const socket = listenWithSyncedClock();

		receiveDelayedAudio(socket, 10_000, 70);
		vi.advanceTimersByTime(RECONNECT_MS);

		expect(socket.close).toHaveBeenCalled();
		expect(FakeStreamSocket.instances).toHaveLength(2);
	});

	it("stays connected when it is on time", () => {
		const socket = listenWithSyncedClock();

		receiveDelayedAudio(socket, 50, 70);

		expect(socket.close).not.toHaveBeenCalled();
	});

	it("stays connected through a short burst", () => {
		const socket = listenWithSyncedClock();

		receiveDelayedAudio(socket, 3000, 20);
		receiveDelayedAudio(socket, 50, 70);

		expect(socket.close).not.toHaveBeenCalled();
	});
});

describe("over the decode worker", () => {
	const workers: InMemoryStreamWorker[] = [];

	function connectThroughWorker() {
		connection = createListenerConnection(URL);
		connection.open();
		return openSocket(latestSocket());
	}

	beforeEach(() => {
		workers.length = 0;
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

	it("delivers decoded opus with its timeline metadata", async () => {
		const socket = connectThroughWorker();
		const onAudioData = recordAudio();

		connection.joinChannel("red");
		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "Red",
			codec: "opus",
		});
		socket.receive(opusPacket(6));
		await flushMicrotasks();

		expect(workers).toHaveLength(1);
		const [[audio, metadata]] = onAudioData.mock.calls;
		expect(Array.from(new Float32Array(audio))).toEqual([6, -6]);
		expect(metadata).toMatchObject({
			timelineId: "channel:red",
			frameCount: 1,
		});
	});

	it("keeps one socket when the worker crashes during the reconnect wait", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const socket = connectThroughWorker();
		const onAudioData = recordAudio();
		connection.joinChannel("red");

		socket.drop(1006);
		workers[0].fail();
		const fallback = latestSocket();
		fallback.open();
		vi.advanceTimersByTime(RECONNECT_MS);
		const reconnected = latestSocket();
		reconnected.open();
		for (const open of [fallback, reconnected]) {
			confirm(open, "red");
			open.receive(pcm());
		}

		expect(onAudioData).toHaveBeenCalledOnce();
	});

	it("rejoins on the main thread when the worker cannot decode", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		InMemoryStreamWorker.createDecoder = () => {
			throw new Error("WASM unavailable");
		};
		const socket = connectThroughWorker();

		connection.joinChannel("red");
		socket.receiveJson({
			type: "subscribed",
			channelId: "red",
			channelName: "Red",
			codec: "opus",
		});
		const mainThreadSocket = latestSocket();
		mainThreadSocket.open();

		expect(workers[0].terminate).toHaveBeenCalledOnce();
		expect(mainThreadSocket).not.toBe(socket);
		expect(requestsOf(mainThreadSocket)).toEqual([
			{ type: "subscribe", channelId: "red", codecs: ["opus", "pcm"] },
		]);
	});

	it("stays connected when the worker fails to load", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		connectThroughWorker();

		workers[0].fail();
		latestSocket().open();

		expect(FakeStreamSocket.instances).toHaveLength(2);
		expect(connection.snapshot().status).toBe("connected");
	});
});

it("asks for PCM when no thread can decode opus", () => {
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	connection = createListenerConnection(URL, () =>
		createMainThreadTransport({
			createSocket: (url) => new FakeStreamSocket(url),
			createDecoder: () => {
				throw new Error("WASM unavailable");
			},
		}),
	);
	connection.open();
	const socket = openSocket(latestSocket());

	connection.joinChannel("red");
	socket.receiveJson({
		type: "subscribed",
		channelId: "red",
		channelName: "Red",
		codec: "opus",
	});

	expect(requestsOf(socket)).toContainEqual({
		type: "subscribe",
		channelId: "red",
		codecs: ["pcm"],
	});
});
