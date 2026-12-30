import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	type PermissionsState,
	usePermissions,
} from "../lib/permissions-context";
import { PermissionsProvider } from "./PermissionsProvider";

let recording = "granted";
let renders = 0;
let latest: PermissionsState | null = null;

function Consumer() {
	latest = usePermissions();
	renders++;
	return null;
}

beforeEach(() => {
	vi.useFakeTimers();
	recording = "granted";
	renders = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => Response.json({ supported: true, recording })),
	);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("does not re-render consumers when a poll returns the same status", async () => {
	render(
		<PermissionsProvider>
			<Consumer />
		</PermissionsProvider>,
	);
	await act(async () => {});
	expect(latest?.blocked).toBe(false);
	const settled = renders;
	await act(() => vi.advanceTimersByTimeAsync(12_000));
	expect(fetch).toHaveBeenCalledTimes(4);
	expect(renders).toBe(settled);
});

it("reopens setup when recording access is revoked", async () => {
	render(
		<PermissionsProvider>
			<Consumer />
		</PermissionsProvider>,
	);
	await act(async () => {});
	act(() => latest?.closeSetup());
	expect(latest?.setupOpen).toBe(false);
	recording = "missing";
	await act(() => vi.advanceTimersByTimeAsync(4000));
	expect(latest?.blocked).toBe(true);
	expect(latest?.setupOpen).toBe(true);
});

it("reports an unknown recording state as unavailable", async () => {
	recording = "surprise";
	render(
		<PermissionsProvider>
			<Consumer />
		</PermissionsProvider>,
	);
	await act(async () => {});
	expect(latest?.status).toMatchObject({
		recording: "unavailable",
		error: "Could not check recording access. Restart DiscoFish to try again.",
	});
});

it("keeps the Mac setup closed for a failure on a host that doesn't need it", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () =>
			Response.json({ supported: false, recording: "unavailable" }),
		),
	);
	render(
		<PermissionsProvider>
			<Consumer />
		</PermissionsProvider>,
	);
	await act(async () => {
		await vi.advanceTimersByTimeAsync(0);
	});
	act(() => latest?.closeSetup());

	act(() => latest?.reportError("That channel is gone."));

	expect(latest?.setupOpen).toBe(false);
	expect(latest?.issue).toBeNull();
});

it("still opens the Mac setup for a failure where it can help", async () => {
	render(
		<PermissionsProvider>
			<Consumer />
		</PermissionsProvider>,
	);
	await act(async () => {
		await vi.advanceTimersByTimeAsync(0);
	});
	act(() => latest?.closeSetup());

	act(() => latest?.reportError("Could not start capture."));

	expect(latest?.setupOpen).toBe(true);
});
