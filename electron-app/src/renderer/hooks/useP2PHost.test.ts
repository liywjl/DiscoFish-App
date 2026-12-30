import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useP2PHost } from "./useP2PHost";

function hostStatus(pairingCode: string) {
	return new Response(
		JSON.stringify({
			supported: true,
			host: { enabled: true, pairingCode, connectedPeers: 0 },
		}),
	);
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("does not let a poll in flight during a reset bring back the old code", async () => {
	let answerPoll: ((response: Response) => void) | undefined;
	let reads = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn((_url: string, init?: RequestInit) => {
			if (init?.method === "POST") return Promise.resolve(hostStatus("new"));
			reads++;
			if (reads === 1) return Promise.resolve(hostStatus("old"));
			return new Promise<Response>((resolve) => {
				answerPoll = resolve;
			});
		}),
	);
	vi.useFakeTimers({ shouldAdvanceTime: true });
	const { result } = renderHook(() => useP2PHost(false));
	await waitFor(() =>
		expect(result.current.status?.host?.pairingCode).toBe("old"),
	);
	await act(() => vi.advanceTimersByTimeAsync(5000));

	await act(() => result.current.resetCode());
	await act(async () => {
		answerPoll?.(hostStatus("old"));
		await vi.advanceTimersByTimeAsync(0);
	});

	expect(answerPoll).toBeDefined();
	expect(result.current.status?.host?.pairingCode).toBe("new");
});
