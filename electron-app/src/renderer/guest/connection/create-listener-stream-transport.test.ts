import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStreamSocket } from "../../testing/fake-stream-socket";
import { InMemoryStreamWorker } from "../../testing/in-memory-stream-worker";
import { createListenerStreamTransport } from "./create-listener-stream-transport";

const STREAM_URL = "ws://host/api/stream-ws";

describe("createListenerStreamTransport", () => {
	beforeEach(() => {
		FakeStreamSocket.instances = [];
		vi.stubGlobal("WebSocket", FakeStreamSocket);
	});

	afterEach(() => {
		delete window.discofishTestHooks;
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("streams on the main thread when a test asks for page-visible sockets", () => {
		const startWorker = vi.fn();
		vi.stubGlobal("Worker", startWorker);
		window.discofishTestHooks = { mainThreadListenerStream: true };

		createListenerStreamTransport().connect(STREAM_URL, vi.fn());

		expect(startWorker).not.toHaveBeenCalled();
		expect(FakeStreamSocket.instances).toHaveLength(1);
	});

	it("decodes on the main thread when workers are unavailable", () => {
		vi.stubGlobal("Worker", undefined);

		createListenerStreamTransport().connect(STREAM_URL, vi.fn());

		expect(FakeStreamSocket.instances.map((socket) => socket.url)).toEqual([
			STREAM_URL,
		]);
	});

	it("decodes on the main thread when the worker cannot start", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		vi.stubGlobal(
			"Worker",
			class {
				constructor() {
					throw new Error("Blocked by policy");
				}
			},
		);

		createListenerStreamTransport().connect(STREAM_URL, vi.fn());

		expect(FakeStreamSocket.instances).toHaveLength(1);
	});

	it("streams through a module worker aligned to the page clock", () => {
		const started: { url: URL; options: WorkerOptions }[] = [];
		const workers: InMemoryStreamWorker[] = [];
		vi.stubGlobal(
			"Worker",
			class extends InMemoryStreamWorker {
				constructor(url: URL, options: WorkerOptions) {
					super();
					started.push({ url, options });
					workers.push(this);
				}
			},
		);

		createListenerStreamTransport().connect(STREAM_URL, vi.fn());

		expect(started[0].url.pathname).toMatch(/listener-stream\.worker\.ts$/);
		expect(started[0].options.type).toBe("module");
		expect(workers[0].commands).toEqual([
			{
				type: "connect",
				connectionId: 1,
				url: STREAM_URL,
				pageTimeOrigin: performance.timeOrigin,
			},
		]);
	});
});
