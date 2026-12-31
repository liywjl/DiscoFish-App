import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAvailableApps } from "../lib/available-apps";
import { useAvailableApps } from "./useAvailableApps";

vi.mock("../lib/available-apps", () => ({
	readAvailableApps: vi.fn(),
}));

const read = vi.mocked(readAvailableApps);
const player = {
	id: 7,
	title: "Player",
	appPid: 7,
	appName: "Player",
};

async function settledHook() {
	read.mockResolvedValue({ apps: [], helperReady: true });
	const hook = renderHook(() =>
		useAvailableApps({ blocked: false, refreshKey: 0 }),
	);
	await waitFor(() => expect(hook.result.current.isLoadingInputs).toBe(false));
	read.mockResolvedValue({ apps: [player], helperReady: true });
	return hook;
}

beforeEach(() => {
	read.mockReset();
});

describe("useAvailableApps", () => {
	it("lists a player started after the host when the window regains focus", async () => {
		const { result } = await settledHook();

		await act(async () => {
			window.dispatchEvent(new Event("focus"));
		});

		await waitFor(() => expect(result.current.availableApps).toEqual([player]));
	});

	it("refreshes on request, as when the picker opens", async () => {
		const { result } = await settledHook();

		await act(async () => {
			result.current.refreshApps();
		});

		await waitFor(() => expect(result.current.availableApps).toEqual([player]));
	});
});
