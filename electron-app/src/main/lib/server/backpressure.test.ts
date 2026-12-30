import { describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import {
	sendSnapshot,
	sendStateChange,
	WS_BACKPRESSURE_HARD_LIMIT_BYTES,
	WS_BACKPRESSURE_SOFT_LIMIT_BYTES,
} from "./backpressure";

function fakeClient(bufferedAmount: number, readyState = WebSocket.OPEN) {
	return {
		readyState,
		bufferedAmount,
		send: vi.fn(),
		terminate: vi.fn(),
	} as unknown as WebSocket & {
		send: ReturnType<typeof vi.fn>;
		terminate: ReturnType<typeof vi.fn>;
	};
}

const BACKED_UP = WS_BACKPRESSURE_SOFT_LIMIT_BYTES + 1;
const STALLED = WS_BACKPRESSURE_HARD_LIMIT_BYTES + 1;

describe("control message backpressure", () => {
	it.each([
		["snapshot", sendSnapshot],
		["state change", sendStateChange],
	])("sends a %s to a client that keeps up", (_kind, send) => {
		const client = fakeClient(0);
		send(client, "{}");
		expect(client.send).toHaveBeenCalledWith("{}");
	});

	it("skips a snapshot for a client that is falling behind", () => {
		const client = fakeClient(BACKED_UP);
		sendSnapshot(client, "{}");
		expect(client.send).not.toHaveBeenCalled();
		expect(client.terminate).not.toHaveBeenCalled();
	});

	it("still queues a state change for a client that is falling behind", () => {
		const client = fakeClient(BACKED_UP);
		sendStateChange(client, '{"type":"subscribed"}');
		expect(client.send).toHaveBeenCalledWith('{"type":"subscribed"}');
	});

	it.each([
		["snapshot", sendSnapshot],
		["state change", sendStateChange],
	])("drops a client that stopped reading instead of queueing a %s", (_kind, send) => {
		const client = fakeClient(STALLED);
		send(client, "{}");
		expect(client.send).not.toHaveBeenCalled();
		expect(client.terminate).toHaveBeenCalledOnce();
	});

	it("ignores sockets that are not open", () => {
		const client = fakeClient(0, WebSocket.CLOSING);
		sendStateChange(client, "{}");
		sendSnapshot(client, "{}");
		expect(client.send).not.toHaveBeenCalled();
		expect(client.terminate).not.toHaveBeenCalled();
	});
});
