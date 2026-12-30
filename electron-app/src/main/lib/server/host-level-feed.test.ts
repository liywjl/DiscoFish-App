// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { AudioLevels } from "../../../shared/host-events";
import {
	levelsChangedMeaningfully,
	METER_CHANGE_THRESHOLD,
	startHostLevelFeed,
} from "./host-level-feed";

class FakeSocket extends EventEmitter {
	readyState = WebSocket.OPEN;
	bufferedAmount = 0;
	send = vi.fn();
	close = vi.fn();

	messages() {
		return this.send.mock.calls.map(([payload]) => JSON.parse(payload));
	}
}

class FakeSubscribers extends EventEmitter {
	clients = new Set<WebSocket>();

	join() {
		const socket = new FakeSocket();
		const client = socket as unknown as WebSocket;
		this.clients.add(client);
		this.emit("connection", client);
		return socket;
	}

	leave(socket: FakeSocket) {
		this.clients.delete(socket as unknown as WebSocket);
		socket.emit("close");
	}
}

function levelsAt(level: number, bands = [0, 0, 0, 0, 0, 0]): AudioLevels {
	return {
		streamLevels: { music: level },
		streamFrequencyBands: { music: bands },
	};
}

describe("levelsChangedMeaningfully", () => {
	it("ignores changes smaller than the meter threshold", () => {
		const nudge = METER_CHANGE_THRESHOLD - 1;
		expect(
			levelsChangedMeaningfully(levelsAt(100), levelsAt(100 + nudge)),
		).toBe(false);
		expect(
			levelsChangedMeaningfully(
				levelsAt(100, [50, 0, 0, 0, 0, 0]),
				levelsAt(100, [50 - nudge, 0, 0, 0, 0, 0]),
			),
		).toBe(false);
	});

	it("reports level and band moves at the threshold", () => {
		const step = METER_CHANGE_THRESHOLD;
		expect(levelsChangedMeaningfully(levelsAt(100), levelsAt(100 + step))).toBe(
			true,
		);
		expect(
			levelsChangedMeaningfully(
				levelsAt(100),
				levelsAt(100, [0, 0, step, 0, 0, 0]),
			),
		).toBe(true);
	});

	it("always reports reaching or leaving silence", () => {
		expect(levelsChangedMeaningfully(levelsAt(1), levelsAt(0))).toBe(true);
		expect(levelsChangedMeaningfully(levelsAt(0), levelsAt(1))).toBe(true);
	});

	it("reports streams appearing or disappearing", () => {
		const silent = { streamLevels: {}, streamFrequencyBands: {} };
		expect(levelsChangedMeaningfully(silent, levelsAt(0))).toBe(true);
		expect(levelsChangedMeaningfully(levelsAt(0), silent)).toBe(true);
	});
});

describe("startHostLevelFeed", () => {
	let subscribers: FakeSubscribers;
	let current: AudioLevels;
	const readLevels = vi.fn(() => current);

	beforeEach(() => {
		vi.useFakeTimers();
		subscribers = new FakeSubscribers();
		current = levelsAt(0);
		readLevels.mockClear();
		startHostLevelFeed({ subscribers, readLevels, intervalMs: 50 });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("does not sample meters until a host subscribes", () => {
		vi.advanceTimersByTime(1000);
		expect(readLevels).not.toHaveBeenCalled();
	});

	it("greets each subscriber with the current levels", () => {
		current = levelsAt(80);
		const host = subscribers.join();
		expect(host.messages()).toEqual([
			{ type: "audio_levels", ...levelsAt(80) },
		]);
	});

	it("pushes only meaningful changes at the fixed rate", () => {
		const host = subscribers.join();
		vi.advanceTimersByTime(200);
		expect(host.send).toHaveBeenCalledOnce();
		current = levelsAt(90);
		vi.advanceTimersByTime(50);
		expect(host.messages().at(-1)).toMatchObject({
			streamLevels: { music: 90 },
		});
		expect(host.send).toHaveBeenCalledTimes(2);
	});

	it("stops sampling once the last subscriber leaves", () => {
		const first = subscribers.join();
		const second = subscribers.join();
		subscribers.leave(first);
		vi.advanceTimersByTime(50);
		const callsWhileSubscribed = readLevels.mock.calls.length;
		expect(callsWhileSubscribed).toBeGreaterThan(1);
		subscribers.leave(second);
		vi.advanceTimersByTime(1000);
		expect(readLevels).toHaveBeenCalledTimes(callsWhileSubscribed);
	});

	it("skips subscribers whose socket is backed up", () => {
		const host = subscribers.join();
		host.bufferedAmount = 2 * 1024 * 1024;
		current = levelsAt(200);
		vi.advanceTimersByTime(50);
		expect(host.send).toHaveBeenCalledOnce();
	});
});
