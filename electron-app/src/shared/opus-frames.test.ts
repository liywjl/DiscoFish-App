import { describe, expect, it } from "vitest";
import { packOpusFrames, unpackOpusFrames } from "./opus-frames";

describe("opus frame packing", () => {
	it("round-trips a sequence of frames", () => {
		const frames = [
			new Uint8Array([1, 2, 3]),
			new Uint8Array([0xff, 0x00, 0x80, 0x7f]),
			new Uint8Array([9]),
		];

		const packed = packOpusFrames(frames);
		expect(packed.byteLength).toBe(2 + 3 + 2 + 4 + 2 + 1);

		const unpacked = unpackOpusFrames(packed);
		expect(unpacked.map((f) => Array.from(f))).toEqual(
			frames.map((f) => Array.from(f)),
		);
	});

	it("writes little-endian u16 length prefixes", () => {
		const packed = packOpusFrames([new Uint8Array(300)]);
		expect(packed[0]).toBe(300 & 0xff);
		expect(packed[1]).toBe(300 >> 8);
		expect(packed.byteLength).toBe(302);
	});

	it("handles empty input and zero-length frames", () => {
		expect(packOpusFrames([]).byteLength).toBe(0);
		expect(unpackOpusFrames(new ArrayBuffer(0))).toEqual([]);

		const packed = packOpusFrames([new Uint8Array([]), new Uint8Array([5])]);
		const unpacked = unpackOpusFrames(packed);
		expect(unpacked).toHaveLength(2);
		expect(unpacked[0].byteLength).toBe(0);
		expect(Array.from(unpacked[1])).toEqual([5]);
	});

	it("accepts ArrayBufferView input with a non-zero byte offset", () => {
		const packed = packOpusFrames([
			new Uint8Array([1, 2]),
			new Uint8Array([3]),
		]);
		const padded = new Uint8Array(packed.byteLength + 4);
		padded.set(packed, 4);
		const view = new Uint8Array(padded.buffer, 4, packed.byteLength);

		const unpacked = unpackOpusFrames(view);
		expect(unpacked.map((f) => Array.from(f))).toEqual([[1, 2], [3]]);
	});

	it("returns frames that own their bytes (copies, not views)", () => {
		const packed = packOpusFrames([new Uint8Array([42])]);
		const [frame] = unpackOpusFrames(packed);
		packed.fill(0);
		expect(frame[0]).toBe(42);
	});

	it("rejects truncated payloads", () => {
		const packed = packOpusFrames([new Uint8Array([1, 2, 3, 4])]);
		expect(() => unpackOpusFrames(packed.slice(0, 1))).toThrow(
			"Truncated opus frame length prefix",
		);
		expect(() => unpackOpusFrames(packed.slice(0, 4))).toThrow(
			"Truncated opus frame payload",
		);
	});

	it("rejects frames larger than a u16 length prefix can express", () => {
		expect(() => packOpusFrames([new Uint8Array(65536)])).toThrow(
			"Opus frame too large",
		);
	});
});
