import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineOpusEncoder } from "../../main/lib/server/opus-encoder";
import {
	CaptureCancelledError,
	createLoopbackCapture,
	encodeLoopbackFrame,
	parseHelperMessage,
} from "./windows-loopback-capture";

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function fakeTrack() {
	return { stop: vi.fn() };
}

function fakeMedia({ audioTracks = 1 } = {}) {
	const video = [fakeTrack()];
	const audio = Array.from({ length: audioTracks }, fakeTrack);
	return {
		tracks: [...video, ...audio],
		getVideoTracks: () => video,
		getAudioTracks: () => audio,
		getTracks: () => [...video, ...audio],
	};
}

class FakeAudioContext {
	static instances: FakeAudioContext[] = [];
	static addModule = vi.fn(async () => undefined);
	state: AudioContextState = "running";
	destination = {};
	audioWorklet = { addModule: FakeAudioContext.addModule };
	resume = vi.fn(async () => undefined);
	close = vi.fn(async () => {
		this.state = "closed";
	});
	createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }));
	createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn() }));

	constructor() {
		FakeAudioContext.instances.push(this);
	}
}

class FakeWorkletNode {
	static instances: FakeWorkletNode[] = [];
	port: { onmessage: ((event: { data: Float32Array }) => void) | null } = {
		onmessage: null,
	};
	connect = vi.fn();
	disconnect = vi.fn();

	constructor() {
		FakeWorkletNode.instances.push(this);
	}
}

const getDisplayMedia = vi.fn();
const RENDER_QUANTUM_SAMPLES = 256;

function deliverRenderQuanta(count: number) {
	const { port } =
		FakeWorkletNode.instances[FakeWorkletNode.instances.length - 1];
	for (let quantum = 0; quantum < count; quantum++) {
		const samples = new Float32Array(RENDER_QUANTUM_SAMPLES);
		samples.forEach((_, index) => {
			samples[index] = (quantum * RENDER_QUANTUM_SAMPLES + index) / 1_000_000;
		});
		port.onmessage?.({ data: samples });
	}
}

function sentPayloads(transport: ReturnType<typeof createTransport>) {
	return transport.sendFrame.mock.calls.map(
		([frame]) => new Float32Array(frame, 8),
	);
}

function createTransport() {
	return { sendJson: vi.fn(), sendFrame: vi.fn() };
}

function sentTypes(transport: ReturnType<typeof createTransport>) {
	return transport.sendJson.mock.calls.map(([message]) => message.type);
}

function expectAllStopped(media: ReturnType<typeof fakeMedia>) {
	for (const track of media.tracks) expect(track.stop).toHaveBeenCalled();
}

beforeEach(() => {
	FakeAudioContext.instances = [];
	FakeAudioContext.addModule = vi.fn(async () => undefined);
	FakeWorkletNode.instances = [];
	getDisplayMedia.mockReset();
	vi.stubGlobal("AudioContext", FakeAudioContext);
	vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
	vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("createLoopbackCapture", () => {
	it("shares one capture between concurrent start requests", async () => {
		const pending = deferred<ReturnType<typeof fakeMedia>>();
		getDisplayMedia.mockReturnValue(pending.promise);
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);

		const first = capture.start();
		const second = capture.start();
		pending.resolve(fakeMedia());
		await Promise.all([first, second]);

		expect(getDisplayMedia).toHaveBeenCalledOnce();
		expect(FakeAudioContext.instances).toHaveLength(1);
		expect(sentTypes(transport)).toEqual(["register_stream"]);
	});

	it("cancels a start when stopped while the picker is open", async () => {
		const pending = deferred<ReturnType<typeof fakeMedia>>();
		getDisplayMedia.mockReturnValue(pending.promise);
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);
		const media = fakeMedia();

		const starting = capture.start();
		await capture.stop();
		pending.resolve(media);

		await expect(starting).rejects.toBeInstanceOf(CaptureCancelledError);
		expectAllStopped(media);
		expect(FakeAudioContext.instances).toHaveLength(0);
		expect(transport.sendJson).not.toHaveBeenCalled();
	});

	it("releases the context and tracks when stopped while the worklet loads", async () => {
		const media = fakeMedia();
		getDisplayMedia.mockResolvedValue(media);
		const loading = deferred<undefined>();
		FakeAudioContext.addModule = vi.fn(() => loading.promise);
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);

		const starting = capture.start();
		await vi.waitFor(() =>
			expect(FakeAudioContext.addModule).toHaveBeenCalled(),
		);
		await capture.stop();
		loading.resolve(undefined);

		await expect(starting).rejects.toBeInstanceOf(CaptureCancelledError);
		expect(FakeAudioContext.instances[0].close).toHaveBeenCalledOnce();
		expectAllStopped(media);
		expect(FakeWorkletNode.instances).toHaveLength(0);
		expect(transport.sendJson).not.toHaveBeenCalled();
	});

	it("releases the context and tracks when the worklet fails to load", async () => {
		const media = fakeMedia();
		getDisplayMedia.mockResolvedValue(media);
		FakeAudioContext.addModule = vi.fn(async () => {
			throw new Error("worklet missing");
		});
		const capture = createLoopbackCapture(createTransport());

		await expect(capture.start()).rejects.toThrow("worklet missing");

		expect(FakeAudioContext.instances[0].close).toHaveBeenCalledOnce();
		expectAllStopped(media);
	});

	it("stops every track when Windows provides no audio track", async () => {
		const media = fakeMedia({ audioTracks: 0 });
		getDisplayMedia.mockResolvedValue(media);
		const capture = createLoopbackCapture(createTransport());

		await expect(capture.start()).rejects.toThrow(
			"Windows did not provide a system audio track.",
		);

		expectAllStopped(media);
		expect(FakeAudioContext.instances).toHaveLength(0);
	});

	it("starts a fresh capture after a cancelled start", async () => {
		const stale = deferred<ReturnType<typeof fakeMedia>>();
		getDisplayMedia
			.mockReturnValueOnce(stale.promise)
			.mockResolvedValueOnce(fakeMedia());
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);

		const cancelled = capture.start();
		await capture.stop();
		const restarted = capture.start();
		stale.resolve(fakeMedia());

		await expect(cancelled).rejects.toBeInstanceOf(CaptureCancelledError);
		await expect(restarted).resolves.toBeUndefined();
		expect(sentTypes(transport)).toEqual(["register_stream"]);
	});

	it("forwards worklet audio and unregisters the stream on stop", async () => {
		const media = fakeMedia();
		getDisplayMedia.mockResolvedValue(media);
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);

		await capture.start();
		deliverRenderQuanta(8);
		await capture.stop();

		const [payload] = sentPayloads(transport);
		expect(payload[1]).toBeCloseTo(1 / 1_000_000, 8);
		expect(FakeWorkletNode.instances[0].disconnect).toHaveBeenCalled();
		expect(FakeAudioContext.instances[0].close).toHaveBeenCalledOnce();
		expectAllStopped(media);
		expect(sentTypes(transport)).toEqual(["register_stream", "stop_stream"]);
	});

	it("registers last when started again while the old capture is closing", async () => {
		getDisplayMedia.mockImplementation(async () => fakeMedia());
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);
		await capture.start();
		const closed = deferred<void>();
		FakeAudioContext.instances[0].close.mockReturnValue(closed.promise);

		const stopping = capture.stop();
		await capture.start();
		closed.resolve();
		await stopping;

		expect(sentTypes(transport)).toEqual([
			"register_stream",
			"stop_stream",
			"register_stream",
		]);
	});
});

describe("createLoopbackCapture framing", () => {
	it("sends frames the Opus encoder accepts", async () => {
		getDisplayMedia.mockResolvedValue(fakeMedia());
		const transport = createTransport();
		await createLoopbackCapture(transport).start();

		deliverRenderQuanta(30);

		const payloads = sentPayloads(transport);
		expect(payloads.length).toBeGreaterThan(0);
		const encoder = new TimelineOpusEncoder();
		for (const payload of payloads) {
			expect(encoder.encodePacket(payload)).not.toBeNull();
		}
		encoder.destroy();
	});

	it("keeps every sample in order across frames", async () => {
		getDisplayMedia.mockResolvedValue(fakeMedia());
		const transport = createTransport();
		await createLoopbackCapture(transport).start();

		deliverRenderQuanta(30);

		const samples = sentPayloads(transport).flatMap((payload) => [...payload]);
		expect(samples.length).toBeGreaterThan(0);
		samples.forEach((sample, index) => {
			expect(sample).toBeCloseTo(index / 1_000_000, 5);
		});
	});

	it("does not carry a partial frame into the next capture", async () => {
		getDisplayMedia.mockResolvedValue(fakeMedia());
		const transport = createTransport();
		const capture = createLoopbackCapture(transport);
		await capture.start();
		deliverRenderQuanta(1);
		await capture.stop();
		await capture.start();

		deliverRenderQuanta(8);

		const [payload] = sentPayloads(transport);
		expect(payload[0]).toBe(0);
		expect(payload.length).toBe(1920);
	});
});

describe("encodeLoopbackFrame", () => {
	it("prefixes samples with the protocol version and system audio id", () => {
		const frame = encodeLoopbackFrame(new Float32Array([1, 2]));
		const header = new DataView(frame);

		expect(header.getUint32(0, true)).toBe(1);
		expect(header.getUint32(4, true)).toBe(1);
		expect(Array.from(new Float32Array(frame, 8))).toEqual([1, 2]);
	});
});

describe("parseHelperMessage", () => {
	it("reads the message type and request id", () => {
		expect(
			parseHelperMessage('{"type":"list_windows","requestId":"r1"}'),
		).toEqual({ type: "list_windows", requestId: "r1" });
	});

	it.each(["not json", "[]", "null", "42"])("rejects %s", (data) => {
		expect(parseHelperMessage(data)).toBeNull();
	});

	it("drops fields with the wrong type", () => {
		expect(parseHelperMessage('{"type":7,"requestId":["r1"]}')).toEqual({
			type: undefined,
			requestId: undefined,
		});
	});
});
