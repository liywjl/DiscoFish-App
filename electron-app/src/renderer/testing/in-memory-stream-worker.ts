import { vi } from "vitest";
import {
	createPageClock,
	type StreamCommand,
	type StreamEnvelope,
} from "../guest/connection/listener-stream-protocol";
import type { StreamWorker } from "../guest/connection/listener-stream-transport";
import { createListenerStreamWorkerHost } from "../guest/connection/listener-stream-worker-host";
import type { OpusFrameDecoder } from "../guest/connection/opus-stream-decoder";
import { createReadyOpusDecoder, FakeStreamSocket } from "./fake-stream-socket";

export class InMemoryStreamWorker implements StreamWorker {
	static createDecoder: () => OpusFrameDecoder = createReadyOpusDecoder;
	onmessage: ((event: MessageEvent<StreamEnvelope>) => void) | null = null;
	onerror: ((event: ErrorEvent) => void) | null = null;
	readonly commands: StreamCommand[] = [];
	terminate = vi.fn();
	private readonly host = createListenerStreamWorkerHost({
		post: (envelope, transfer) =>
			this.deliver(structuredClone(envelope, { transfer })),
		createClock: (pageTimeOrigin) =>
			createPageClock(pageTimeOrigin, performance),
		createSocket: (url) => new FakeStreamSocket(url),
		createDecoder: () => InMemoryStreamWorker.createDecoder(),
	});

	postMessage(command: StreamCommand) {
		this.commands.push(command);
		this.host.handle(structuredClone(command));
	}

	fail() {
		this.onerror?.(new ErrorEvent("error"));
	}

	private deliver(envelope: StreamEnvelope) {
		this.onmessage?.(new MessageEvent("message", { data: envelope }));
	}
}
