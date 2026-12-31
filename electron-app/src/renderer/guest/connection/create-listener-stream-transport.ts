import { listenerDiagnostics } from "../../support-report/diagnostics";
import { createDeferredOpusDecoder } from "./deferred-opus-decoder";
import {
	createFallbackTransport,
	createMainThreadTransport,
	createWorkerTransport,
	type StreamTransport,
} from "./listener-stream-transport";

declare global {
	interface Window {
		discofishTestHooks?: { mainThreadListenerStream?: boolean };
	}
}

function supportsDecodeWorker(): boolean {
	return typeof Worker !== "undefined";
}

function isMainThreadStreamRequested(): boolean {
	return window.discofishTestHooks?.mainThreadListenerStream === true;
}

function shouldStreamOnMainThread(): boolean {
	return isMainThreadStreamRequested() || !supportsDecodeWorker();
}

function streamOnMainThread(): StreamTransport {
	return createMainThreadTransport({
		createDecoder: createDeferredOpusDecoder,
	});
}

function startDecodeWorker(): StreamTransport {
	const worker = new Worker(
		new URL("./listener-stream.worker.ts", import.meta.url),
		{ type: "module", name: "listener-stream" },
	);
	return createWorkerTransport(worker, performance.timeOrigin);
}

function recordMainThreadFallback() {
	console.warn(
		"[listener-stream] Decode worker unavailable — decoding on the main thread",
	);
	listenerDiagnostics.record("codec.main-thread");
}

export function createListenerStreamTransport(): StreamTransport {
	if (shouldStreamOnMainThread()) return streamOnMainThread();
	try {
		return createFallbackTransport(
			startDecodeWorker(),
			streamOnMainThread,
			recordMainThreadFallback,
		);
	} catch (error) {
		console.warn("[listener-stream] Could not start decode worker:", error);
		return streamOnMainThread();
	}
}
