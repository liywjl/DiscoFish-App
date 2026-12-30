import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useScreenWakeLock } from "./useScreenWakeLock";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("party screen wake lock", () => {
	it("reacquires after returning to the page and releases on exit", async () => {
		const first = {
			released: false,
			release: vi.fn().mockResolvedValue(undefined),
		};
		const second = {
			released: false,
			release: vi.fn().mockResolvedValue(undefined),
		};
		const request = vi
			.fn()
			.mockResolvedValueOnce(first)
			.mockResolvedValueOnce(second);
		vi.stubGlobal("navigator", { wakeLock: { request } });
		const { unmount } = renderHook(useScreenWakeLock);
		await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
		first.released = true;
		await act(async () => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
		expect(request).toHaveBeenCalledTimes(2);
		unmount();
		expect(second.release).toHaveBeenCalledOnce();
	});

	it("releases a lock that arrives after the display has closed", async () => {
		let resolve!: (lock: object) => void;
		const request = vi.fn(
			() =>
				new Promise((done) => {
					resolve = done;
				}),
		);
		vi.stubGlobal("navigator", { wakeLock: { request } });
		const { unmount } = renderHook(useScreenWakeLock);
		unmount();
		const release = vi.fn().mockResolvedValue(undefined);
		await act(async () => {
			resolve({ released: false, release });
		});
		expect(release).toHaveBeenCalledOnce();
	});

	it("tolerates denied requests", async () => {
		const request = vi.fn().mockRejectedValue(new Error("Denied"));
		vi.stubGlobal("navigator", { wakeLock: { request } });
		const { unmount } = renderHook(useScreenWakeLock);
		await waitFor(() => expect(request).toHaveBeenCalledOnce());
		unmount();
	});
});
