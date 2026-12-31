import { describe, expect, it, vi } from "vitest";
import { TimelineOpusEncoder } from "../../../server/audio/opus-encoder";
import { packOpusFrames } from "../../../shared/opus-frames";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import {
	DEFAULT_MAX_QUEUED_PACKETS,
	interleaveChannelData,
	type OpusFrameDecoder,
	OpusStreamDecoder,
} from "./opus-stream-decoder";
import { createWasmOpusDecoder } from "./wasm-opus-decoder";

function makeMetadata(
	overrides: Partial<TimelineAudioMetadata> = {},
): TimelineAudioMetadata {
	return {
		timelineId: "channel_1",
		timelineKind: "channel",
		firstFrameIndex: 0,
		frameCount: 4800,
		sampleRate: 48000,
		channels: 2,
		serverTimeMs: 1000,
		codec: "opus",
		...overrides,
	};
}

function makePacket(byte: number): ArrayBuffer {
	const packed = packOpusFrames([new Uint8Array([byte])]);
	return toArrayBuffer(packed);
}

function stereoSine(frames: number) {
	const input = new Float32Array(frames * 2);
	for (let i = 0; i < frames; i++) {
		const sample = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
		input[i * 2] = sample;
		input[i * 2 + 1] = sample;
	}
	return input;
}

function toArrayBuffer(view: Uint8Array) {
	return view.buffer.slice(
		view.byteOffset,
		view.byteOffset + view.byteLength,
	) as ArrayBuffer;
}

async function waitUntil(done: () => boolean) {
	for (let i = 0; i < 200 && !done(); i++) {
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

function leftCorrelationAt(
	input: Float32Array,
	decoded: Float32Array,
	lag: number,
) {
	let dot = 0;
	let refEnergy = 0;
	let decEnergy = 0;
	for (let i = 0; i < 3500; i++) {
		const a = input[i * 2];
		const b = decoded[(i + lag) * 2];
		dot += a * b;
		refEnergy += a * a;
		decEnergy += b * b;
	}
	return dot / Math.sqrt(refEnergy * decEnergy + 1e-12);
}

function bestLeftCorrelation(input: Float32Array, decoded: Float32Array) {
	let best = -1;
	for (let lag = 0; lag < 960; lag++)
		best = Math.max(best, leftCorrelationAt(input, decoded, lag));
	return best;
}

interface MockControls {
	decoder: OpusFrameDecoder;
	resolveReady: () => void;
	rejectReady: (err: unknown) => void;
	decodeFrames: ReturnType<typeof vi.fn>;
	free: ReturnType<typeof vi.fn>;
}

function makeMockDecoder(samplesPerFrame = 960): MockControls {
	let resolveReady: () => void = () => {};
	let rejectReady: (err: unknown) => void = () => {};
	const ready = new Promise<void>((resolve, reject) => {
		resolveReady = resolve;
		rejectReady = reject;
	});
	const decodeFrames = vi.fn((frames: Uint8Array[]) => {
		const samples = frames.length * samplesPerFrame;
		// Mark each output sample with the first byte of the first frame so
		// tests can verify ordering: left = byte, right = -byte.
		const marker = frames[0]?.[0] ?? 0;
		return {
			channelData: [
				new Float32Array(samples).fill(marker),
				new Float32Array(samples).fill(-marker),
			],
			samplesDecoded: samples,
			sampleRate: 48000,
		};
	});
	const free = vi.fn();
	return {
		decoder: { ready, decodeFrames, free },
		resolveReady,
		rejectReady,
		decodeFrames,
		free,
	};
}

async function flushMicrotasks() {
	for (let i = 0; i < 8; i++) {
		await Promise.resolve();
	}
}

describe("interleaveChannelData", () => {
	it("re-interleaves planar channels to [L, R, L, R, ...]", () => {
		const out = interleaveChannelData(
			[new Float32Array([1, 2, 3]), new Float32Array([-1, -2, -3])],
			3,
		);
		expect(Array.from(out)).toEqual([1, -1, 2, -2, 3, -3]);
	});

	it("ignores samples beyond samplesDecoded", () => {
		const out = interleaveChannelData(
			[new Float32Array([1, 2, 99]), new Float32Array([-1, -2, -99])],
			2,
		);
		expect(Array.from(out)).toEqual([1, -1, 2, -2]);
	});
});

describe("OpusStreamDecoder", () => {
	it("queues packets until the decoder is ready, then flushes them in order", async () => {
		const mock = makeMockDecoder();
		const decoded: number[] = [];
		const onError = vi.fn();
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: (pcm) => decoded.push(pcm[0]),
			onError,
		});

		decoder.push(makePacket(3), makeMetadata());
		decoder.push(makePacket(7), makeMetadata());
		expect(decoder.isReady).toBe(false);
		expect(decoder.queuedPacketCount).toBe(2);
		expect(decoded).toEqual([]);

		mock.resolveReady();
		await flushMicrotasks();

		expect(decoder.isReady).toBe(true);
		expect(decoded).toEqual([3, 7]);
		expect(decoder.queuedPacketCount).toBe(0);
		expect(onError).not.toHaveBeenCalled();

		decoder.push(makePacket(9), makeMetadata());
		expect(decoded).toEqual([3, 7, 9]);
		decoder.destroy();
		expect(mock.free).toHaveBeenCalled();
	});

	it("drops the oldest packets beyond the queue limit", async () => {
		const mock = makeMockDecoder();
		const decoded: number[] = [];
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: (pcm) => decoded.push(pcm[0]),
			onError: vi.fn(),
			maxQueuedPackets: 3,
		});

		for (let i = 1; i <= 6; i++) {
			decoder.push(makePacket(i), makeMetadata());
		}
		expect(decoder.queuedPacketCount).toBe(3);

		mock.resolveReady();
		await flushMicrotasks();
		expect(decoded).toEqual([4, 5, 6]);
		decoder.destroy();
	});

	it("keeps a bounded queue while a restart after a quiet spell never finishes", async () => {
		const first = makeMockDecoder();
		const restarted = makeMockDecoder();
		const mocks = [first, restarted];
		const decoder = new OpusStreamDecoder({
			createDecoder: () => (mocks.shift() ?? restarted).decoder,
			onDecoded: () => {},
			onError: vi.fn(),
			maxQueuedPackets: 3,
		});
		first.resolveReady();
		await flushMicrotasks();
		decoder.push(makePacket(1), makeMetadata({ serverTimeMs: 1000 }));

		for (let i = 0; i < 100; i++) {
			decoder.push(
				makePacket(2),
				makeMetadata({ serverTimeMs: 2000 + i * 100 }),
			);
		}

		expect(decoder.queuedPacketCount).toBe(30);
		decoder.destroy();
	});

	it("defaults to a queue of 30 packets", () => {
		expect(DEFAULT_MAX_QUEUED_PACKETS).toBe(30);
	});

	it("delivers interleaved stereo PCM with frameCount = decoded frames", async () => {
		const mock = makeMockDecoder(960);
		let received: {
			pcm: Float32Array;
			metadata: TimelineAudioMetadata;
		} | null = null;
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: (pcm, metadata) => {
				received = { pcm, metadata };
			},
			onError: vi.fn(),
		});
		mock.resolveReady();
		await flushMicrotasks();

		// 5 length-prefixed frames -> mock decodes 5 * 960 = 4800 frames.
		const packed = packOpusFrames([
			new Uint8Array([2]),
			new Uint8Array([2]),
			new Uint8Array([2]),
			new Uint8Array([2]),
			new Uint8Array([2]),
		]);
		decoder.push(
			packed.buffer.slice(0, packed.byteLength) as ArrayBuffer,
			makeMetadata({ frameCount: 9999 }),
		);

		expect(mock.decodeFrames).toHaveBeenCalledTimes(1);
		expect(mock.decodeFrames.mock.calls[0][0]).toHaveLength(5);
		expect(received).not.toBeNull();
		const result = received as unknown as {
			pcm: Float32Array;
			metadata: TimelineAudioMetadata;
		};
		expect(result.metadata.frameCount).toBe(4800);
		expect(result.pcm).toHaveLength(4800 * 2);
		// Interleaved [L, R, L, R...] with L=2, R=-2 from the mock.
		expect(result.pcm[0]).toBe(2);
		expect(result.pcm[1]).toBe(-2);
		expect(result.pcm[2]).toBe(2);
		decoder.destroy();
	});

	it("fails once via onError when decoder construction throws", () => {
		const onError = vi.fn();
		const decoder = new OpusStreamDecoder({
			createDecoder: () => {
				throw new Error("no wasm in this browser");
			},
			onDecoded: vi.fn(),
			onError,
		});

		expect(decoder.isFailed).toBe(true);
		expect(onError).toHaveBeenCalledTimes(1);
		// Pushing after failure is a no-op, not a crash.
		decoder.push(makePacket(1), makeMetadata());
		expect(onError).toHaveBeenCalledTimes(1);
	});

	it("fails via onError when the browser has no WebAssembly", async () => {
		vi.stubGlobal("WebAssembly", undefined);
		try {
			const onError = vi.fn();
			const decoder = new OpusStreamDecoder({
				createDecoder: createWasmOpusDecoder,
				onDecoded: vi.fn(),
				onError,
			});
			await new Promise((resolve) => setTimeout(resolve, 500));

			expect(onError).toHaveBeenCalledTimes(1);
			expect(decoder.isFailed).toBe(true);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("fails via onError when the ready promise rejects", async () => {
		const mock = makeMockDecoder();
		const onError = vi.fn();
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: vi.fn(),
			onError,
		});

		decoder.push(makePacket(1), makeMetadata());
		mock.rejectReady(new Error("init failed"));
		await flushMicrotasks();

		expect(decoder.isFailed).toBe(true);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(decoder.queuedPacketCount).toBe(0);
		expect(mock.free).toHaveBeenCalled();
	});

	it("fails via onError when decoding throws", async () => {
		const mock = makeMockDecoder();
		mock.decodeFrames.mockImplementation(() => {
			throw new Error("corrupt frame");
		});
		const onError = vi.fn();
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: vi.fn(),
			onError,
		});
		mock.resolveReady();
		await flushMicrotasks();

		decoder.push(makePacket(1), makeMetadata());
		expect(decoder.isFailed).toBe(true);
		expect(onError).toHaveBeenCalledTimes(1);
	});

	it("does not fire onError after destroy", async () => {
		const mock = makeMockDecoder();
		const onError = vi.fn();
		const decoder = new OpusStreamDecoder({
			createDecoder: () => mock.decoder,
			onDecoded: vi.fn(),
			onError,
		});
		decoder.destroy();
		mock.rejectReady(new Error("too late"));
		await flushMicrotasks();
		expect(onError).not.toHaveBeenCalled();
	});

	it.each([
		4800, 480,
	])("decodes consecutive %i-frame packets with the real opus-decoder", async (packetFrames) => {
		// Server-side encode: 100ms of 440Hz stereo sine via opusscript.
		const encoder = new TimelineOpusEncoder();
		const frames = 4800;
		const input = stereoSine(frames);

		// Client-side decode with the real WASM decoder.
		const decodedPackets: Float32Array[] = [];
		let failure: unknown = null;
		const decoder = new OpusStreamDecoder({
			createDecoder: createWasmOpusDecoder,
			onDecoded: (pcm) => decodedPackets.push(pcm),
			onError: (err) => {
				failure = err;
			},
		});
		for (let offset = 0; offset < frames; offset += packetFrames) {
			const packetInput = input.subarray(
				offset * 2,
				(offset + packetFrames) * 2,
			);
			const packed = encoder.encodePacket(packetInput);
			if (!packed) throw new Error(`Packet at frame ${offset} did not encode`);
			expect(packed.byteLength).toBeLessThan(packetInput.byteLength * 0.15);
			decoder.push(toArrayBuffer(packed), {
				...makeMetadata(),
				firstFrameIndex: offset,
				frameCount: packetFrames,
			});
		}

		const packetCount = frames / packetFrames;
		await waitUntil(() => decodedPackets.length >= packetCount || !!failure);
		expect(failure).toBeNull();
		expect(decodedPackets).toHaveLength(packetCount);
		for (const packet of decodedPackets)
			expect(packet).toHaveLength(packetFrames * 2);
		const pcm = new Float32Array(
			decodedPackets.flatMap((packet) => Array.from(packet)),
		);
		expect(pcm).toHaveLength(frames * 2);

		// Lag-search correlation on the left channel to absorb codec delay.
		expect(bestLeftCorrelation(input, pcm)).toBeGreaterThan(0.95);

		decoder.destroy();
		encoder.destroy();
	}, 15000);
	it("plays sound coming back after a quiet spell at its own level", async () => {
		// A tone plays, then the channel is quiet for 2s. The host starts its
		// encoder afresh, and the sound comes back partway into its first packet,
		// as a Linux recorder's first audio after a player reopens its stream does.
		const PACKET_FRAMES = 960;
		const LEVEL = 0.2;
		const tone = (frequency: number, packets: number, silentFrames = 0) => {
			const samples = new Float32Array(packets * PACKET_FRAMES * 2);
			for (let i = silentFrames; i < packets * PACKET_FRAMES; i++) {
				const t = (i - silentFrames) / 48000;
				const sample = LEVEL * Math.sin(2 * Math.PI * frequency * t);
				samples[i * 2] = sample;
				samples[i * 2 + 1] = sample;
			}
			return samples;
		};
		const decoded: Float32Array[] = [];
		const decoder = new OpusStreamDecoder({
			createDecoder: createWasmOpusDecoder,
			onDecoded: (pcm) => decoded.push(pcm),
			onError: () => {},
		});
		const play = (
			encoder: TimelineOpusEncoder,
			samples: Float32Array,
			startMs: number,
		) => {
			for (let at = 0; at < samples.length; at += PACKET_FRAMES * 2) {
				const packed = encoder.encodePacket(
					samples.subarray(at, at + PACKET_FRAMES * 2),
				);
				if (!packed) throw new Error("Packet did not encode");
				decoder.push(toArrayBuffer(packed), {
					...makeMetadata(),
					frameCount: PACKET_FRAMES,
					serverTimeMs: startMs + (at / 2 / 48000) * 1000,
				});
			}
		};
		await waitUntil(() => decoder.isReady);
		const before = new TimelineOpusEncoder();
		play(before, tone(600, 50), 1000);
		await waitUntil(() => decoded.length >= 50);
		const after = new TimelineOpusEncoder();
		play(after, tone(650, 10, 200), 4000);
		await waitUntil(() => decoded.length >= 60);

		let peak = 0;
		for (const packet of decoded.slice(50))
			for (const sample of packet) peak = Math.max(peak, Math.abs(sample));
		expect(decoded).toHaveLength(60);
		expect(peak).toBeLessThan(LEVEL * 1.15);

		decoder.destroy();
		before.destroy();
		after.destroy();
	}, 15000);
	describe("sound arriving all at once after a stalled link", () => {
		const PACKET_FRAMES = 960;
		const sound = stereoSine(60 * PACKET_FRAMES);

		function sendSound(
			decoder: OpusStreamDecoder,
			packets: number,
			startMs: number,
		) {
			const encoder = new TimelineOpusEncoder();
			for (let i = 0; i < packets; i++) {
				const packed = encoder.encodePacket(
					sound.subarray(i * PACKET_FRAMES * 2, (i + 1) * PACKET_FRAMES * 2),
				);
				if (!packed) throw new Error("Packet did not encode");
				decoder.push(toArrayBuffer(packed), {
					...makeMetadata(),
					frameCount: PACKET_FRAMES,
					serverTimeMs: startMs + i * 20,
				});
			}
			encoder.destroy();
		}

		async function playingDecoder(decoded: Float32Array[]) {
			const decoder = new OpusStreamDecoder({
				createDecoder: createWasmOpusDecoder,
				onDecoded: (pcm) => decoded.push(pcm),
				onError: () => {},
			});
			await waitUntil(() => decoder.isReady);
			sendSound(decoder, 15, 1000);
			await waitUntil(() => decoded.length >= 15);
			return decoder;
		}

		it("decodes short sounds with a quiet spell between them", async () => {
			const decoded: Float32Array[] = [];
			const decoder = await playingDecoder(decoded);
			sendSound(decoder, 5, 2000);
			sendSound(decoder, 5, 2400);
			sendSound(decoder, 5, 2800);
			await waitUntil(() => decoded.length >= 30);

			expect(decoded).toHaveLength(30);
			decoder.destroy();
		}, 15000);

		it("decodes a long sound whole", async () => {
			const decoded: Float32Array[] = [];
			const decoder = await playingDecoder(decoded);
			sendSound(decoder, 60, 2000);
			await waitUntil(() => decoded.length >= 75);

			expect(decoded).toHaveLength(75);
			decoder.destroy();
		}, 15000);
	});
});
