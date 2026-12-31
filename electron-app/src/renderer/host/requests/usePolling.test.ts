import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type PollingOptions, usePolling } from "./usePolling";

let hidden = false;

beforeEach(() => {
	vi.useFakeTimers();
	hidden = false;
	vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function poll(task: () => Promise<void> | void, options: PollingOptions) {
	return renderHook(({ options }) => usePolling(task, options), {
		initialProps: { options },
	});
}

it("runs immediately, then waits for each run to finish before scheduling the next", async () => {
	let finish!: () => void;
	const task = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	poll(task, { intervalMs: 100 });
	await act(() => vi.advanceTimersByTimeAsync(1000));
	expect(task).toHaveBeenCalledOnce();
	await act(async () => finish());
	await act(() => vi.advanceTimersByTimeAsync(99));
	expect(task).toHaveBeenCalledOnce();
	await act(() => vi.advanceTimersByTimeAsync(1));
	expect(task).toHaveBeenCalledTimes(2);
});

it("can wait one interval before the first run", async () => {
	const task = vi.fn();
	poll(task, { intervalMs: 100, runImmediately: false });
	await act(() => vi.advanceTimersByTimeAsync(99));
	expect(task).not.toHaveBeenCalled();
	await act(() => vi.advanceTimersByTimeAsync(1));
	expect(task).toHaveBeenCalledOnce();
});

it("keeps polling after a failed run", async () => {
	const task = vi.fn().mockRejectedValueOnce(new Error("offline"));
	poll(task, { intervalMs: 100 });
	await act(() => vi.advanceTimersByTimeAsync(100));
	expect(task).toHaveBeenCalledTimes(2);
});

it("asks for the next delay after every run", async () => {
	const delays = [100, 500];
	const task = vi.fn();
	poll(task, { nextDelayMs: () => delays.shift() ?? 1000 });
	await act(() => vi.advanceTimersByTimeAsync(100));
	expect(task).toHaveBeenCalledTimes(2);
	await act(() => vi.advanceTimersByTimeAsync(499));
	expect(task).toHaveBeenCalledTimes(2);
	await act(() => vi.advanceTimersByTimeAsync(1));
	expect(task).toHaveBeenCalledTimes(3);
});

it("pauses while hidden and runs as soon as the page is visible again", async () => {
	const task = vi.fn();
	poll(task, { intervalMs: 100, pauseWhenHidden: true });
	await act(async () => {});
	hidden = true;
	act(() => document.dispatchEvent(new Event("visibilitychange")));
	await act(() => vi.advanceTimersByTimeAsync(1000));
	expect(task).toHaveBeenCalledOnce();
	hidden = false;
	await act(async () => document.dispatchEvent(new Event("visibilitychange")));
	expect(task).toHaveBeenCalledTimes(2);
});

it("refreshes on window focus only when asked to", async () => {
	const task = vi.fn();
	const view = poll(task, { intervalMs: 10_000 });
	await act(async () => window.dispatchEvent(new Event("focus")));
	expect(task).toHaveBeenCalledOnce();
	view.rerender({ options: { intervalMs: 10_000, refreshOnFocus: true } });
	await act(async () => {});
	await act(async () => window.dispatchEvent(new Event("focus")));
	expect(task).toHaveBeenCalledTimes(3);
});

it("queues one manual refresh behind a run in flight", async () => {
	let finish!: () => void;
	const task = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	const { result } = poll(task, { intervalMs: 10_000 });
	await act(async () => {});
	act(() => {
		result.current();
		result.current();
	});
	expect(task).toHaveBeenCalledOnce();
	await act(async () => finish());
	expect(task).toHaveBeenCalledTimes(2);
});

it("does not run while disabled and aborts the signal on unmount", async () => {
	const signals: AbortSignal[] = [];
	const task = vi.fn((signal: AbortSignal) => {
		signals.push(signal);
	});
	const view = renderHook(
		({ enabled }) => usePolling(task, { intervalMs: 100, enabled }),
		{ initialProps: { enabled: false } },
	);
	await act(() => vi.advanceTimersByTimeAsync(1000));
	expect(task).not.toHaveBeenCalled();
	view.rerender({ enabled: true });
	await act(async () => {});
	view.unmount();
	expect(signals[0].aborted).toBe(true);
	await act(() => vi.advanceTimersByTimeAsync(1000));
	expect(task).toHaveBeenCalledOnce();
});

it("uses the latest task without restarting the loop", async () => {
	const first = vi.fn();
	const second = vi.fn();
	const view = renderHook(({ task }) => usePolling(task, { intervalMs: 100 }), {
		initialProps: { task: first },
	});
	await act(async () => {});
	view.rerender({ task: second });
	await act(() => vi.advanceTimersByTimeAsync(100));
	expect(first).toHaveBeenCalledOnce();
	expect(second).toHaveBeenCalledOnce();
});
