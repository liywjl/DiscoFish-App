import type { OpusFrameDecoder } from "./opus-stream-decoder";

export function createDeferredOpusDecoder(): OpusFrameDecoder {
	let decoder: OpusFrameDecoder | null = null;
	let isFreed = false;

	async function load() {
		const { createWasmOpusDecoder } = await import("./wasm-opus-decoder");
		if (isFreed) return;
		decoder = createWasmOpusDecoder();
		await decoder.ready;
	}

	return {
		ready: load(),
		decodeFrames(frames) {
			if (!decoder) throw new Error("The Opus decoder has not loaded");
			return decoder.decodeFrames(frames);
		},
		free() {
			isFreed = true;
			decoder?.free();
			decoder = null;
		},
	};
}
