import { describe, expect, it } from "vitest";
import {
	isValidChannelCount,
	isValidInterleavedSampleCount,
	isValidPcmFloat32ByteLength,
	PCM_FLOAT32_BYTES,
} from "./audio-format";

describe("audio format validation", () => {
	it("accepts complete interleaved stereo Float32 frames", () => {
		expect(isValidInterleavedSampleCount(960, 2)).toBe(true);
		expect(isValidPcmFloat32ByteLength(960 * PCM_FLOAT32_BYTES, 2)).toBe(true);
	});

	it("rejects partial interleaved frames", () => {
		expect(isValidInterleavedSampleCount(961, 2)).toBe(false);
		expect(isValidPcmFloat32ByteLength(961 * PCM_FLOAT32_BYTES, 2)).toBe(false);
	});

	it("rejects invalid channel counts and byte lengths", () => {
		expect(isValidChannelCount(0)).toBe(false);
		expect(isValidChannelCount(1.5)).toBe(false);
		expect(isValidPcmFloat32ByteLength(3, 2)).toBe(false);
		expect(isValidPcmFloat32ByteLength(0, 2)).toBe(false);
	});
});
