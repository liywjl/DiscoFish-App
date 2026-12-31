import { OpusDecoder } from "opus-decoder";
import type { OpusFrameDecoder } from "./opus-stream-decoder";

// Without WebAssembly (iOS Lockdown Mode, a browser running sites without its
// JIT) opus-decoder never becomes ready and never says why, so the listener
// would wait in silence instead of falling back to PCM.
export function createWasmOpusDecoder(): OpusFrameDecoder {
	if (typeof WebAssembly === "undefined")
		throw new Error("WebAssembly is unavailable");
	return new OpusDecoder() as unknown as OpusFrameDecoder;
}
