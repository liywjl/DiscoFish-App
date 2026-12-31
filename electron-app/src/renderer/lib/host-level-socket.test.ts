import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	INITIAL_RECONNECT_DELAY_MS,
	MAX_RECONNECT_DELAY_MS,
	subscribeToAudioLevels,
} from "./host-level-socket";

class FakeWebSocket {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static instances: FakeWebSocket[] = [];
	readyState = FakeWebSocket.CONNECTING;
	onopen: (() => void) | null = null;
	onmessage: ((event: { data: unknown }) => void) | null = null;
	onclose: (() => void) | null = null;
	close = vi.fn();

	constructor(readonly url: string) {
		FakeWebSocket.instances.push(this);
	}

	open() {
		this.readyState = FakeWebSocket.OPEN;
		this.onopen?.();
	}

	drop() {
		this.onclose?.();
	}

	receive(data: unknown) {
		this.onmessage?.({ data });
	}
}

const reading = {
	streamLevels: { music: 120 },
	streamFrequencyBands: { music: [1, 2, 3, 4, 5, 6] },
};
const latestSocket = () => FakeWebSocket.instances.at(-1) as FakeWebSocket;

function subscribe() {
	const onLevels = vi.fn();
	const onDisconnect = vi.fn();
	const subscription = subscribeToAudioLevels({
		url: "ws://host/api/host/events-ws?token=t",
		onLevels,
		onDisconnect,
	});
	return { subscription, onLevels, onDisconnect };
}

beforeEach(() => {
	vi.useFakeTimers();
	FakeWebSocket.instances = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("delivers pushed levels and ignores unrelated or malformed frames", () => {
	const { onLevels } = subscribe();
	latestSocket().open();
	latestSocket().receive(JSON.stringify({ type: "audio_levels", ...reading }));
	latestSocket().receive(JSON.stringify({ type: "channels" }));
	latestSocket().receive("not json");
	latestSocket().receive(new ArrayBuffer(4));
	expect(onLevels).toHaveBeenCalledOnce();
	expect(onLevels).toHaveBeenCalledWith(reading);
});

it("reconnects with a doubling delay capped at the maximum", () => {
	const { onDisconnect } = subscribe();
	let expectedDelay = INITIAL_RECONNECT_DELAY_MS;
	for (let attempt = 1; attempt <= 8; attempt++) {
		latestSocket().drop();
		vi.advanceTimersByTime(expectedDelay - 1);
		expect(FakeWebSocket.instances).toHaveLength(attempt);
		vi.advanceTimersByTime(1);
		expect(FakeWebSocket.instances).toHaveLength(attempt + 1);
		expectedDelay = Math.min(expectedDelay * 2, MAX_RECONNECT_DELAY_MS);
	}
	expect(onDisconnect).toHaveBeenCalledTimes(8);
});

it("resets the backoff once a connection opens", () => {
	subscribe();
	latestSocket().drop();
	vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MS);
	latestSocket().drop();
	vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MS * 2);
	latestSocket().open();
	latestSocket().drop();
	vi.advanceTimersByTime(INITIAL_RECONNECT_DELAY_MS);
	expect(FakeWebSocket.instances).toHaveLength(4);
});

it("closes without reconnecting, deferring a pending handshake until it opens", () => {
	const { subscription, onDisconnect } = subscribe();
	const pending = latestSocket();
	subscription.close();
	expect(pending.close).not.toHaveBeenCalled();
	pending.open();
	expect(pending.close).toHaveBeenCalledOnce();
	pending.drop();
	vi.advanceTimersByTime(MAX_RECONNECT_DELAY_MS);
	expect(FakeWebSocket.instances).toHaveLength(1);
	expect(onDisconnect).not.toHaveBeenCalled();
});

it("cancels a scheduled reconnect when closed", () => {
	const { subscription } = subscribe();
	latestSocket().drop();
	subscription.close();
	vi.advanceTimersByTime(MAX_RECONNECT_DELAY_MS);
	expect(FakeWebSocket.instances).toHaveLength(1);
});
