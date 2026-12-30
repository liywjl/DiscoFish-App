import { describe, expect, it, vi } from "vitest";
import {
	interleavedToAudioBuffer,
	readInterleavedPcm,
	scheduleInterleavedPcm,
} from "./pcm-playback";

function fakeContext() {
	const sources: Array<{
		buffer: unknown;
		connect: ReturnType<typeof vi.fn>;
		start: ReturnType<typeof vi.fn>;
		onended: (() => void) | null;
	}> = [];
	const ctx = {
		sampleRate: 48000,
		createBuffer: vi.fn((channels: number, frames: number, rate: number) => {
			const data = Array.from(
				{ length: channels },
				() => new Float32Array(frames),
			);
			return {
				duration: frames / rate,
				numberOfChannels: channels,
				getChannelData: (channel: number) => data[channel],
			};
		}),
		createBufferSource: vi.fn(() => {
			const source = {
				buffer: null as unknown,
				connect: vi.fn(),
				start: vi.fn(),
				onended: null as (() => void) | null,
			};
			sources.push(source);
			return source;
		}),
	};
	return { ctx: ctx as unknown as BaseAudioContext, sources };
}

describe("readInterleavedPcm", () => {
	it("reads whole interleaved frames", () => {
		const data = new Float32Array([0.1, 0.2, 0.3, 0.4]).buffer;

		expect(readInterleavedPcm(data, 2)).toHaveLength(4);
	});

	it("rejects byte lengths that are not whole float samples", () => {
		expect(readInterleavedPcm(new ArrayBuffer(6), 1)).toBeNull();
	});

	it("rejects partial frames and empty packets", () => {
		expect(readInterleavedPcm(new Float32Array(3).buffer, 2)).toBeNull();
		expect(readInterleavedPcm(new ArrayBuffer(0), 2)).toBeNull();
	});
});

describe("interleavedToAudioBuffer", () => {
	it("splits interleaved samples into one array per channel", () => {
		const { ctx } = fakeContext();
		const samples = new Float32Array([1, -1, 2, -2, 3, -3]);

		const buffer = interleavedToAudioBuffer(ctx, samples, {
			channels: 2,
			sampleRate: 48000,
		});

		expect(Array.from(buffer.getChannelData(0))).toEqual([1, 2, 3]);
		expect(Array.from(buffer.getChannelData(1))).toEqual([-1, -2, -3]);
		expect(ctx.createBuffer).toHaveBeenCalledWith(2, 3, 48000);
	});
});

describe("scheduleInterleavedPcm", () => {
	function scheduleAt(startTime: number, sampleRate: number) {
		const { ctx, sources } = fakeContext();
		const endTime = scheduleInterleavedPcm({
			ctx,
			samples: new Float32Array(960),
			format: { channels: 2, sampleRate },
			destination: {} as AudioNode,
			sources: new Set(),
			startTime,
		});
		return { startedAt: sources[0].start.mock.calls[0][0], endTime };
	}

	// Chromium otherwise reads the whole buffer through linear interpolation,
	// which dulls treble and extrapolates a click at the end of every chunk.
	it("starts on a whole sample of the output", () => {
		const { startedAt, endTime } = scheduleAt(1.23456789, 48000);

		const startFrame = startedAt * 48000;
		expect(startFrame).toBeCloseTo(Math.round(startFrame), 6);
		expect(Math.abs(startedAt - 1.23456789)).toBeLessThanOrEqual(1 / 48000);
		expect(endTime).toBeCloseTo(startedAt + 480 / 48000, 9);
	});

	it("keeps chunks joined when the output runs at another rate", () => {
		const { startedAt } = scheduleAt(1.23456789, 44100);

		expect(startedAt).toBe(1.23456789);
	});

	it("starts a tracked source and returns when it finishes", () => {
		const { ctx, sources } = fakeContext();
		const destination = {} as AudioNode;
		const tracked = new Set<AudioScheduledSourceNode>();

		const endTime = scheduleInterleavedPcm({
			ctx,
			samples: new Float32Array(4800 * 2),
			format: { channels: 2, sampleRate: 48000 },
			destination,
			sources: tracked,
			startTime: 5,
		});

		const [source] = sources;
		expect(endTime).toBeCloseTo(5.1);
		expect(source.connect).toHaveBeenCalledWith(destination);
		expect(source.start).toHaveBeenCalledWith(5);
		expect(tracked.size).toBe(1);
		source.onended?.();
		expect(tracked.size).toBe(0);
	});
});
