import { createDiagnostics } from "@discofish/protocol";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useListenerReport } from "../../../mobile-app/hooks/useListenerReport";

afterEach(() => vi.useRealTimers());

it("collects only the requested listener snapshot and times out stale responses", async () => {
	vi.useFakeTimers();
	const { result } = renderHook(useListenerReport);
	const injectJavaScript = vi.fn();
	Object.assign(result.current.webview, { current: { injectJavaScript } });
	const pending = result.current.collect();
	const script = injectJavaScript.mock.calls[0][0] as string;
	const requestId = script.match(/id:("[^"]+")/)?.[1];
	if (!requestId) throw new Error("Snapshot request has no id");
	const id = JSON.parse(requestId);
	const source = {
		role: "listener",
		availability: "available",
		snapshot: createDiagnostics().snapshot(),
	};
	result.current.receive(
		JSON.stringify({ type: "discofish-support", id: "stale", source }),
	);
	result.current.receive(
		JSON.stringify({ type: "discofish-support", id, source }),
	);
	await expect(pending).resolves.toMatchObject(source);
	const timedOut = result.current.collect();
	await act(() => vi.advanceTimersByTimeAsync(2000));
	await expect(timedOut).resolves.toEqual({
		role: "listener",
		availability: "unavailable",
	});
});

it("resolves missing, failed and unmounted WebViews without hanging", async () => {
	const { result, unmount } = renderHook(useListenerReport);
	await expect(result.current.collect()).resolves.toMatchObject({
		availability: "unavailable",
	});
	Object.assign(result.current.webview, {
		current: {
			injectJavaScript: () => {
				throw new Error("closed");
			},
		},
	});
	await expect(result.current.collect()).resolves.toMatchObject({
		availability: "unavailable",
	});
	Object.assign(result.current.webview, {
		current: { injectJavaScript: vi.fn() },
	});
	const pending = result.current.collect();
	unmount();
	await expect(pending).resolves.toMatchObject({ availability: "unavailable" });
});
