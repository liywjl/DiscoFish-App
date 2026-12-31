import { afterEach, describe, expect, it, vi } from "vitest";
import { HelperReplyWaiters } from "./helper-replies";

afterEach(() => {
	vi.useRealTimers();
});

describe("HelperReplyWaiters", () => {
	it("resolves when the next reply of that type arrives", async () => {
		const waiters = new HelperReplyWaiters();
		const reply = waiters.next("windows_list", { timeoutMs: 1000 });
		waiters.deliver("another_list");
		waiters.deliver("windows_list");
		expect(await reply).toBe(true);
	});

	it("gives up after the timeout", async () => {
		vi.useFakeTimers();
		const waiters = new HelperReplyWaiters();
		const reply = waiters.next("windows_list", { timeoutMs: 1000 });
		vi.advanceTimersByTime(1000);
		expect(await reply).toBe(false);
	});

	it("stops waiting when the caller aborts", async () => {
		const waiters = new HelperReplyWaiters();
		const abort = new AbortController();
		const reply = waiters.next("another_list", {
			timeoutMs: 60_000,
			signal: abort.signal,
		});
		abort.abort();
		expect(await reply).toBe(false);
	});

	it("releases every waiter when the helper goes away", async () => {
		const waiters = new HelperReplyWaiters();
		const replies = [
			waiters.next("another_list", { timeoutMs: 60_000 }),
			waiters.next("windows_list", { timeoutMs: 60_000 }),
		];
		waiters.cancelAll();
		expect(await Promise.all(replies)).toEqual([false, false]);
	});
});
