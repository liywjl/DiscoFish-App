import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useThemeMotion } from "./useThemeMotion";

beforeEach(() => {
	localStorage.clear();
	vi.stubGlobal("matchMedia", () =>
		Object.assign(new EventTarget(), { matches: false }),
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("shares changes between mounted controls and responds to other tabs", () => {
	const picker = renderHook(useThemeMotion);
	const listener = renderHook(useThemeMotion);
	act(() => picker.result.current.setEnabled(false));
	expect(listener.result.current.motionAllowed).toBe(false);
	act(() => {
		localStorage.setItem("discofish-theme-animations", "on");
		window.dispatchEvent(
			new StorageEvent("storage", {
				key: "discofish-theme-animations",
				newValue: "on",
			}),
		);
	});
	expect(picker.result.current.motionAllowed).toBe(true);
	expect(listener.result.current.motionAllowed).toBe(true);
});

it("keeps controls and reopened views working when storage writes are blocked", () => {
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new DOMException("Storage full", "QuotaExceededError");
	});
	const picker = renderHook(useThemeMotion);
	act(() => picker.result.current.setEnabled(false));
	expect(picker.result.current.motionAllowed).toBe(false);
	picker.unmount();
	const listener = renderHook(useThemeMotion);
	expect(listener.result.current.motionAllowed).toBe(false);
	act(() => listener.result.current.setEnabled(true));
	expect(listener.result.current.motionAllowed).toBe(true);
});
