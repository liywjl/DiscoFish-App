import { assert, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createReadyOpusDecoder,
	FakeStreamSocket,
	pcmPacket,
} from "../../testing/fake-stream-socket";
import type { StreamEnvelope } from "./listener-stream-protocol";
import {
	createListenerStreamWorkerHost,
	type ListenerStreamWorkerHostOptions,
} from "./listener-stream-worker-host";

function createHost(overrides: Partial<ListenerStreamWorkerHostOptions> = {}) {
	const posted: { envelope: StreamEnvelope; transfer: Transferable[] }[] = [];
	const createClock = vi.fn((pageTimeOrigin: number) => () => pageTimeOrigin);
	const host = createListenerStreamWorkerHost({
		post: (envelope, transfer) => posted.push({ envelope, transfer }),
		createClock,
		createSocket: (url) => new FakeStreamSocket(url),
		createDecoder: createReadyOpusDecoder,
		...overrides,
	});
	return { host, posted, createClock };
}

function connect(
	host: ReturnType<typeof createHost>["host"],
	connectionId: number,
) {
	host.handle({
		type: "connect",
		connectionId,
		url: `ws://host/${connectionId}`,
		pageTimeOrigin: 42,
	});
	return FakeStreamSocket.instances[FakeStreamSocket.instances.length - 1];
}

describe("createListenerStreamWorkerHost", () => {
	beforeEach(() => {
		FakeStreamSocket.instances = [];
	});

	it("tags events with their connection and transfers audio", () => {
		const { host, posted, createClock } = createHost();
		const socket = connect(host, 1);

		socket.open();
		socket.receive(pcmPacket([0.25, -0.25]));

		expect(createClock).toHaveBeenCalledWith(42);
		expect(socket.url).toBe("ws://host/1");
		expect(posted[0]).toEqual({
			envelope: { connectionId: 1, event: { type: "open" } },
			transfer: [],
		});
		const { envelope, transfer } = posted[1];
		assert(envelope.event.type === "audio", "Expected an audio event");
		expect(transfer).toHaveLength(1);
		expect(transfer[0]).toBe(envelope.event.audio);
	});

	it("routes commands to the matching connection only", () => {
		const { host } = createHost();
		const first = connect(host, 1);
		const second = connect(host, 2);
		second.open();
		second.send.mockClear();

		host.handle({ type: "send", connectionId: 1, message: "stale" });
		host.handle({ type: "send", connectionId: 2, message: "current" });
		host.handle({ type: "close", connectionId: 1 });

		expect(first.close).toHaveBeenCalledOnce();
		expect(second.send.mock.calls).toEqual([["current"]]);
		expect(second.close).not.toHaveBeenCalled();

		host.handle({ type: "close", connectionId: 2 });
		expect(second.close).toHaveBeenCalledOnce();
	});

	it("reports a transport failure when the worker cannot open a socket", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const { host, posted } = createHost({
			createSocket: () => {
				throw new Error("WebSocket unavailable");
			},
		});

		host.handle({
			type: "connect",
			connectionId: 3,
			url: "ws://host",
			pageTimeOrigin: 0,
		});

		expect(posted).toEqual([
			{
				envelope: { connectionId: 3, event: { type: "transport_failed" } },
				transfer: [],
			},
		]);
	});
});
