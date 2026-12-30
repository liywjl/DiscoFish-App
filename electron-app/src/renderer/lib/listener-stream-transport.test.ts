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
	createReadyOpusDecoder,
	FakeStreamSocket,
	flushMicrotasks,
	opusPacket,
	pcmPacket,
} from "../testing/fake-stream-socket";
import { InMemoryStreamWorker } from "../testing/in-memory-stream-worker";
import type { StreamEvent } from "./listener-stream-protocol";
import {
	createFallbackTransport,
	createMainThreadTransport,
	createWorkerTransport,
} from "./listener-stream-transport";

const STREAM_URL = "ws://host/api/stream-ws";

function failingDecoder(): never {
	throw new Error("WASM unavailable");
}

function latestSocket() {
	return FakeStreamSocket.instances[FakeStreamSocket.instances.length - 1];
}

function recordEvents() {
	const events: StreamEvent[] = [];
	return { events, onEvent: (event: StreamEvent) => events.push(event) };
}

beforeEach(() => {
	FakeStreamSocket.instances = [];
	InMemoryStreamWorker.createDecoder = createReadyOpusDecoder;
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("createWorkerTransport", () => {
	it("streams through the worker and tracks whether the socket is open", () => {
		const worker = new InMemoryStreamWorker();
		const transport = createWorkerTransport(worker, performance.timeOrigin);
		const { events, onEvent } = recordEvents();

		const connection = transport.connect(STREAM_URL, onEvent);
		const socket = latestSocket();
		expect(connection.isOpen).toBe(false);

		socket.open();
		socket.send.mockClear();
		connection.send("hello");
		socket.receive(pcmPacket([0.5, -0.5]));
		socket.drop(1006);

		expect(socket.url).toBe(STREAM_URL);
		expect(socket.send.mock.calls).toEqual([["hello"]]);
		expect(events.map((event) => event.type)).toEqual([
			"open",
			"audio",
			"closed",
		]);
		const audio = events[1];
		assert(audio.type === "audio", "Expected an audio event");
		expect(Array.from(new Float32Array(audio.audio))).toEqual([0.5, -0.5]);
		expect(connection.isOpen).toBe(false);
	});

	it("ignores events from connections it has moved past", () => {
		const worker = new InMemoryStreamWorker();
		const transport = createWorkerTransport(worker, 0);
		const { events, onEvent } = recordEvents();

		transport.connect(STREAM_URL, onEvent);
		transport.connect(STREAM_URL, onEvent);
		worker.onmessage?.(
			new MessageEvent("message", {
				data: { connectionId: 1, event: { type: "open" } },
			}),
		);

		expect(events).toEqual([]);
	});

	it("stops decoding and closes through the worker", async () => {
		const worker = new InMemoryStreamWorker();
		const transport = createWorkerTransport(worker, 0);
		const { events, onEvent } = recordEvents();
		const connection = transport.connect(STREAM_URL, onEvent);
		const socket = latestSocket();
		socket.receiveJson({ type: "subscribed", channelId: "red", codec: "opus" });
		await flushMicrotasks();

		connection.stopDecoding();
		socket.receive(opusPacket(3));
		connection.close();

		expect(events.map((event) => event.type)).toEqual(["control"]);
		expect(socket.close).toHaveBeenCalledOnce();
	});

	it("reports worker failures now and on later connections", async () => {
		const worker = new InMemoryStreamWorker();
		const transport = createWorkerTransport(worker, 0);
		const first = recordEvents();
		const second = recordEvents();

		transport.connect(STREAM_URL, first.onEvent);
		worker.fail();
		transport.connect(STREAM_URL, second.onEvent);
		await flushMicrotasks();

		expect(first.events).toEqual([{ type: "transport_failed" }]);
		expect(second.events).toEqual([{ type: "transport_failed" }]);
	});

	it("terminates the worker when disposed", () => {
		const worker = new InMemoryStreamWorker();

		createWorkerTransport(worker, 0).dispose();

		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(worker.onmessage).toBeNull();
	});
});

describe("createFallbackTransport", () => {
	function createTransport(createMainThreadDecoder = createReadyOpusDecoder) {
		const worker = new InMemoryStreamWorker();
		const onFallback = vi.fn();
		const transport = createFallbackTransport(
			createWorkerTransport(worker, performance.timeOrigin),
			() =>
				createMainThreadTransport({
					createSocket: (url) => new FakeStreamSocket(url),
					createDecoder: createMainThreadDecoder,
				}),
			onFallback,
		);
		return { worker, onFallback, transport };
	}

	it("reconnects on the main thread when the worker fails", () => {
		const { worker, onFallback, transport } = createTransport();
		const { events, onEvent } = recordEvents();
		const connection = transport.connect(STREAM_URL, onEvent);

		worker.fail();
		const mainThreadSocket = latestSocket();
		mainThreadSocket.open();
		mainThreadSocket.send.mockClear();
		connection.send("hello");

		expect(onFallback).toHaveBeenCalledOnce();
		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(FakeStreamSocket.instances).toHaveLength(2);
		expect(FakeStreamSocket.instances[0].close).toHaveBeenCalledOnce();
		expect(mainThreadSocket.url).toBe(STREAM_URL);
		expect(events).toEqual([{ type: "open" }]);
		expect(connection.isOpen).toBe(true);
		expect(mainThreadSocket.send.mock.calls).toEqual([["hello"]]);
	});

	it("moves opus decoding to the main thread when the worker cannot decode", async () => {
		InMemoryStreamWorker.createDecoder = failingDecoder;
		const { onFallback, transport } = createTransport();
		const { events, onEvent } = recordEvents();
		transport.connect(STREAM_URL, onEvent);

		latestSocket().receiveJson({
			type: "subscribed",
			channelId: "red",
			codec: "opus",
		});
		const mainThreadSocket = latestSocket();
		mainThreadSocket.receiveJson({
			type: "subscribed",
			channelId: "red",
			codec: "opus",
		});
		mainThreadSocket.receive(opusPacket(4));
		await flushMicrotasks();

		expect(onFallback).toHaveBeenCalledOnce();
		expect(events.map((event) => event.type)).toEqual(["control", "audio"]);
	});

	it("passes main-thread codec failures on so the caller can choose pcm", () => {
		InMemoryStreamWorker.createDecoder = failingDecoder;
		const { transport } = createTransport(failingDecoder);
		const { events, onEvent } = recordEvents();
		transport.connect(STREAM_URL, onEvent);

		const subscribed = { type: "subscribed", channelId: "red", codec: "opus" };
		latestSocket().receiveJson(subscribed);
		latestSocket().receiveJson(subscribed);

		expect(events).toContainEqual({
			type: "codec_failed",
			reason: "WASM unavailable",
		});
	});

	it("connects later sessions straight to the fallback", () => {
		const { worker, transport } = createTransport();
		const first = transport.connect(STREAM_URL, vi.fn());
		worker.fail();
		first.close();
		const commandsBefore = worker.commands.length;

		transport.connect(STREAM_URL, vi.fn());

		expect(worker.commands).toHaveLength(commandsBefore);
		expect(FakeStreamSocket.instances).toHaveLength(3);
	});
});
