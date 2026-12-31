import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PerfPayload } from "../../shared/host-payloads";
import { hostFetch } from "../lib/host-api";
import { assessHealth, useHealthMonitor } from "./useHealthStatus";

function basePerfPayload(): PerfPayload {
	return {
		now: Date.now(),
		uptimeSec: 10,
		cpu: {
			percent: 20,
			cores: 8,
			load1: 1,
			load5: 1,
			load15: 1,
		},
		memory: {
			total: 1024,
			free: 512,
			processRss: 128,
		},
		network: {
			audioBytesPerSec: 0,
			audioBytesTotal: 0,
		},
		listeners: {
			total: 0,
			streams: [],
		},
		users: {
			count: 0,
			clients: [],
		},
		eventLoop: {
			lagMs: 0,
		},
		audioQuality: {
			framesEncoded: 100,
			framesDropped: 2,
			softBackpressureDrops: 2,
			hardBackpressureDisconnects: 0,
			encodeErrors: 0,
			inputSamplesClipped: 0,
			inputSamplesInvalid: 0,
			averageEncodeTimeMs: 1,
			maxEncodeTimeMs: 2,
		},
		resources: {},
		helperConnected: true,
	};
}

describe("assessHealth", () => {
	it("accepts performance payloads with backpressure counters", () => {
		const health = assessHealth(basePerfPayload());

		expect(health.level).toBe("ok");
		expect(health.label).toBe("System OK");
	});
});

vi.mock("../lib/host-api", () => ({ hostFetch: vi.fn() }));

function respond(cpu: number, lag = 0) {
	const payload = basePerfPayload();
	payload.cpu.percent = cpu;
	payload.eventLoop.lagMs = lag;
	vi.mocked(hostFetch).mockResolvedValue({
		ok: true,
		json: async () => payload,
	} as Response);
}

async function tick() {
	await act(() => vi.advanceTimersByTimeAsync(5000));
}

describe("health monitoring", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		respond(20);
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		vi.resetAllMocks();
	});

	it("ignores an isolated CPU or event-loop spike", async () => {
		const { result } = renderHook(useHealthMonitor);
		await act(async () => {});
		expect(result.current.level).toBe("ok");
		respond(95);
		await tick();
		expect(result.current.level).toBe("ok");
		respond(20);
		await tick();
		respond(20, 80);
		await tick();
		expect(result.current.level).toBe("ok");
		respond(20);
		await tick();
		expect(result.current.level).toBe("ok");
	});

	it.each([
		[75, "Computer busy"],
		[95, "Computer strained"],
	])("reports sustained CPU pressure at %i%% and confirmed recovery", async (cpu, label) => {
		const { result } = renderHook(useHealthMonitor);
		await act(async () => {});
		respond(cpu);
		await tick();
		await tick();
		expect(result.current.label).toBe(label);
		respond(20);
		await tick();
		expect(result.current.label).toBe(label);
		await tick();
		expect(result.current.level).toBe("ok");
	});

	it("reports continued pressure even when it crosses warning and alert thresholds", async () => {
		const { result } = renderHook(useHealthMonitor);
		await act(async () => {});
		respond(95);
		await tick();
		respond(75);
		await tick();
		expect(result.current.label).toBe("Computer busy");
	});

	it("doesn't name a platform, on hosts that may not be a Mac", async () => {
		const { result } = renderHook(useHealthMonitor);
		const seen = [result.current.label, result.current.message];
		await act(async () => {});
		for (const cpu of [20, 75, 95]) {
			respond(cpu);
			await tick();
			await tick();
			seen.push(result.current.label, result.current.message);
		}

		expect(seen.join(" ")).not.toMatch(/\bMac\b/);
	});

	it("retains the last status after a failed request and retries", async () => {
		const { result } = renderHook(useHealthMonitor);
		await act(async () => {});
		respond(95);
		await tick();
		vi.mocked(hostFetch).mockResolvedValue({ ok: false } as Response);
		await tick();
		expect(result.current.level).toBe("ok");
		respond(95);
		await tick();
		expect(result.current.level).toBe("ok");
		await tick();
		expect(result.current.level).toBe("alert");
	});

	it("ignores stale StrictMode requests and stops polling after unmount", async () => {
		let resolveStale!: (response: Response) => void;
		vi.mocked(hostFetch).mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveStale = resolve;
				}),
		);
		const { result, unmount } = renderHook(useHealthMonitor, {
			wrapper: StrictMode,
		});
		await act(async () => {});
		expect(result.current.level).toBe("ok");
		const payload = basePerfPayload();
		payload.cpu.percent = 95;
		await act(async () =>
			resolveStale({ ok: true, json: async () => payload } as Response),
		);
		expect(result.current.level).toBe("ok");
		await tick();
		expect(hostFetch).toHaveBeenCalledTimes(3);
		unmount();
		await tick();
		expect(hostFetch).toHaveBeenCalledTimes(3);
	});
});
