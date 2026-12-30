import { afterEach, describe, expect, it, vi } from "vitest";
import { coalesce } from "./coalesce";

afterEach(() => vi.useRealTimers());

describe("coalesce", () => {
	it("runs once for a burst of requests within the delay", () => {
		vi.useFakeTimers();
		const task = vi.fn();
		const broadcast = coalesce(task, 100);
		for (let i = 0; i < 50; i++) broadcast.schedule();
		vi.advanceTimersByTime(99);
		expect(task).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(task).toHaveBeenCalledOnce();
		broadcast.schedule();
		vi.advanceTimersByTime(100);
		expect(task).toHaveBeenCalledTimes(2);
	});

	it("does not run after it is cancelled", () => {
		vi.useFakeTimers();
		const task = vi.fn();
		const broadcast = coalesce(task, 100);
		broadcast.schedule();
		broadcast.cancel();
		vi.advanceTimersByTime(1000);
		expect(task).not.toHaveBeenCalled();
	});
});
