// @vitest-environment node
import { HelperFrameKind } from "@discofish/protocol";
import { describe, expect, it } from "vitest";
import {
	AudioFrameAssembler,
	FRAME_BYTES,
	frameHasSound,
	HEADER_BYTES,
} from "./linux-audio-frames";

function bytes(start: number, length: number): Buffer {
	return Buffer.from(
		Array.from({ length }, (_, index) => (start + index) % 256),
	);
}

describe("AudioFrameAssembler", () => {
	it("emits whole frames across uneven chunks", () => {
		const frames: Buffer[] = [];
		const assembler = new AudioFrameAssembler(42, (frame) =>
			frames.push(frame),
		);
		const audio = bytes(0, FRAME_BYTES * 2 + 100);

		assembler.push(audio.subarray(0, 1000));
		assembler.push(audio.subarray(1000, FRAME_BYTES + 7));
		assembler.push(audio.subarray(FRAME_BYTES + 7));

		expect(frames).toHaveLength(2);
		for (const [index, frame] of frames.entries()) {
			expect(frame.readUInt32LE(0)).toBe(HelperFrameKind.window);
			expect(frame.readUInt32LE(4)).toBe(42);
			expect(
				frame
					.subarray(HEADER_BYTES)
					.equals(
						audio.subarray(index * FRAME_BYTES, (index + 1) * FRAME_BYTES),
					),
			).toBe(true);
		}
	});

	it("hands out a fresh buffer for every frame", () => {
		const frames: Buffer[] = [];
		const assembler = new AudioFrameAssembler(1, (frame) => frames.push(frame));
		assembler.push(bytes(0, FRAME_BYTES * 2));
		expect(frames[0]).not.toBe(frames[1]);
	});

	it("drops a partial frame on reset", () => {
		const frames: Buffer[] = [];
		const assembler = new AudioFrameAssembler(1, (frame) => frames.push(frame));
		assembler.push(bytes(0, 100));
		assembler.reset();
		assembler.push(bytes(7, FRAME_BYTES));
		expect(frames).toHaveLength(1);
		expect(frames[0].subarray(HEADER_BYTES).equals(bytes(7, FRAME_BYTES))).toBe(
			true,
		);
	});
});

describe("frameHasSound", () => {
	function frameOf(sample: number) {
		const frame = Buffer.alloc(FRAME_BYTES + HEADER_BYTES);
		for (let at = HEADER_BYTES; at < frame.length; at += 4) {
			frame.writeFloatLE(sample, at);
		}
		return frame;
	}

	it("treats silence as silence, including negative zero", () => {
		expect(frameHasSound(frameOf(0))).toBe(false);
		expect(frameHasSound(frameOf(-0))).toBe(false);
	});

	it("hears quiet audio", () => {
		expect(frameHasSound(frameOf(0.01))).toBe(true);
		expect(frameHasSound(frameOf(-0.01))).toBe(true);
	});
});
