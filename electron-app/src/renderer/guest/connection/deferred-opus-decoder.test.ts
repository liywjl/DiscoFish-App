import { afterEach, expect, it, vi } from "vitest";
import { TimelineOpusEncoder } from "../../../server/audio/opus-encoder";
import { unpackOpusFrames } from "../../../shared/opus-frames";
import { createDeferredOpusDecoder } from "./deferred-opus-decoder";

const PACKET_FRAMES = 960;

afterEach(() => {
	vi.unstubAllGlobals();
});

it("decodes once the decoder has loaded", async () => {
	const encoder = new TimelineOpusEncoder();
	const packed = encoder.encodePacket(new Float32Array(PACKET_FRAMES * 2));
	if (!packed) throw new Error("The packet did not encode");
	const decoder = createDeferredOpusDecoder();
	await decoder.ready;

	const decoded = decoder.decodeFrames(
		unpackOpusFrames(new Uint8Array(packed).buffer),
	);

	expect(decoded.samplesDecoded).toBe(PACKET_FRAMES);
	decoder.free();
	encoder.destroy();
});

it("can be freed while the decoder is still loading", async () => {
	const decoder = createDeferredOpusDecoder();

	decoder.free();

	await expect(decoder.ready).resolves.toBeUndefined();
	expect(() => decoder.decodeFrames([])).toThrow("has not loaded");
});

it("reports a browser without WebAssembly", async () => {
	vi.stubGlobal("WebAssembly", undefined);

	await expect(createDeferredOpusDecoder().ready).rejects.toThrow(
		"WebAssembly is unavailable",
	);
});
