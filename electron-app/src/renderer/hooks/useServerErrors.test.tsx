import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useServerErrors } from "./useServerErrors";

class TestSocket {
	static OPEN = 1;
	static instances: TestSocket[] = [];
	readyState = 0;
	onopen?: () => void;
	onclose?: () => void;
	onmessage?: (event: { data: string }) => void;
	close = vi.fn(() => {
		this.readyState = 3;
		this.onclose?.();
	});
	constructor() {
		TestSocket.instances.push(this);
	}
	open() {
		this.readyState = TestSocket.OPEN;
		this.onopen?.();
	}
	sendError(code: string, message: string) {
		this.onmessage?.({
			data: JSON.stringify({ type: "server_error", code, message }),
		});
	}
}

beforeEach(() => {
	TestSocket.instances = [];
	vi.stubGlobal("WebSocket", TestSocket);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("useServerErrors", () => {
	it("opens one connection in StrictMode and deduplicates server errors", async () => {
		const { result, unmount } = renderHook(useServerErrors, {
			wrapper: StrictMode,
		});
		await act(async () => {});
		expect(TestSocket.instances).toHaveLength(1);
		const socket = TestSocket.instances[0];
		act(() => {
			socket.open();
			socket.sendError("capture", "First failure");
			socket.sendError("capture", "Updated failure");
		});
		expect(result.current.errors).toEqual([
			{ code: "capture", message: "Updated failure" },
		]);
		act(() => result.current.dismiss("capture"));
		expect(result.current.errors).toEqual([]);
		unmount();
		expect(socket.close).toHaveBeenCalledOnce();
	});

	it("finishes a pending handshake before closing after unmount", async () => {
		const { unmount } = renderHook(useServerErrors);
		await act(async () => {});
		const socket = TestSocket.instances[0];
		unmount();
		expect(socket.close).not.toHaveBeenCalled();
		socket.open();
		expect(socket.close).toHaveBeenCalledOnce();
	});

	it("reconnects after disconnect and cancels retries on unmount", async () => {
		vi.useFakeTimers();
		const { unmount } = renderHook(useServerErrors);
		await act(async () => {});
		TestSocket.instances[0].onclose?.();
		act(() => vi.advanceTimersByTime(3000));
		expect(TestSocket.instances).toHaveLength(2);
		TestSocket.instances[1].onclose?.();
		unmount();
		act(() => vi.advanceTimersByTime(3000));
		expect(TestSocket.instances).toHaveLength(2);
	});
});
