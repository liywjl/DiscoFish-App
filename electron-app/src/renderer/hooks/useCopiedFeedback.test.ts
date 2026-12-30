import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCopiedFeedback } from "./useCopiedFeedback";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("useCopiedFeedback", () => {
	it("clears the copied flag after the feedback delay", () => {
		const { result } = renderHook(() => useCopiedFeedback());
		act(() => result.current[1](true));
		expect(result.current[0]).toBe(true);
		act(() => vi.advanceTimersByTime(1199));
		expect(result.current[0]).toBe(true);
		act(() => vi.advanceTimersByTime(1));
		expect(result.current[0]).toBe(false);
	});

	it("cancels the pending reset when unmounted", () => {
		const { result, unmount } = renderHook(() => useCopiedFeedback());
		act(() => result.current[1](true));
		expect(vi.getTimerCount()).toBe(1);
		unmount();
		expect(vi.getTimerCount()).toBe(0);
	});
});
