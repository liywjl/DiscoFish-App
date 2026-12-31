import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { useChannels } from "./useChannels";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.resetAllMocks();
});

it("updates listener counts without posting configuration, and still syncs real edits", async () => {
	vi.useFakeTimers();
	let listeners = 0;
	let name = "Music";
	vi.mocked(hostFetch).mockImplementation(async (_url, init) => {
		if (init?.method === "POST") name = JSON.parse(String(init.body)).name;
		return Response.json({
			channels: [
				{
					id: "music",
					name,
					theme: "jelly",
					inputDetails: [],
					listenerCount: listeners,
				},
			],
		});
	});
	const { result } = renderHook(() => useChannels([]));
	await act(async () => {});
	const posts = () =>
		vi
			.mocked(hostFetch)
			.mock.calls.filter(([, init]) => init?.method === "POST");
	expect(posts()).toHaveLength(0);
	listeners = 12;
	await act(() => vi.advanceTimersByTimeAsync(3000));
	expect(result.current.channels[0].listeners).toBe(12);
	expect(posts()).toHaveLength(0);
	await act(async () => result.current.renameChannel("music", "Dance"));
	expect(posts()).toHaveLength(1);
	expect(posts()[0][0]).toBe("/api/host/channel-command");
	expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({
		action: "update",
		id: "music",
		name: "Dance",
	});
	expect(result.current.channels[0]).toMatchObject({
		name: "Dance",
		listeners: 12,
	});
});

it("keeps the same channel list and actions when a poll returns identical data", async () => {
	vi.useFakeTimers();
	vi.mocked(hostFetch).mockImplementation(async () =>
		Response.json({
			channels: [
				{
					id: "music",
					name: "Music",
					theme: "jelly",
					inputDetails: [{ streamId: "s", name: "Spotify", pid: 1 }],
					listenerCount: 2,
				},
			],
		}),
	);
	const { result } = renderHook(() => useChannels([]));
	await act(async () => {});
	const before = result.current;
	await act(() => vi.advanceTimersByTimeAsync(3000));
	expect(result.current.channels).toBe(before.channels);
	expect(result.current.addChannel).toBe(before.addChannel);
	expect(result.current.removeInput).toBe(before.removeInput);
	expect(result.current.setInputDevice).toBe(before.setInputDevice);
});
