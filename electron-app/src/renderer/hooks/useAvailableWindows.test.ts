import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAvailableWindows } from "../lib/available-windows";
import { useAvailableWindows } from "./useAvailableWindows";

vi.mock("../lib/available-windows", () => ({
	readAvailableWindows: vi.fn(),
}));

const read = vi.mocked(readAvailableWindows);
const player = {
	windowID: 7,
	title: "Player",
	ownerPID: 7,
	ownerAppName: "Player",
};

async function settledHook() {
	read.mockResolvedValue({ windows: [], helperReady: true });
	const hook = renderHook(() =>
		useAvailableWindows({ blocked: false, refreshKey: 0 }),
	);
	await waitFor(() => expect(hook.result.current.isLoadingInputs).toBe(false));
	read.mockResolvedValue({ windows: [player], helperReady: true });
	return hook;
}

beforeEach(() => {
	read.mockReset();
});

describe("useAvailableWindows", () => {
	it("lists a player started after the host when the window regains focus", async () => {
		const { result } = await settledHook();

		await act(async () => {
			window.dispatchEvent(new Event("focus"));
		});

		await waitFor(() =>
			expect(result.current.availableWindows).toEqual([player]),
		);
	});

	it("refreshes on request, as when the picker opens", async () => {
		const { result } = await settledHook();

		await act(async () => {
			result.current.refreshWindows();
		});

		await waitFor(() =>
			expect(result.current.availableWindows).toEqual([player]),
		);
	});
});
