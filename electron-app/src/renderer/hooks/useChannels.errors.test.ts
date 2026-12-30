import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hostFetch } from "../lib/host-api";
import { useChannels } from "./useChannels";

vi.mock("../lib/host-api", () => ({ hostFetch: vi.fn() }));
afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

const microphone = {
	id: 7,
	uid: "built-in",
	name: "Microphone",
	channelCount: 1,
};
const deck = {
	windowID: 11,
	ownerPID: 101,
	ownerAppName: "Music",
	title: "Deck",
};

function hostRefusing(endpoint: string, error: string) {
	vi.mocked(hostFetch).mockImplementation(async (url) => {
		if (url === `/api/host/${endpoint}`)
			return Response.json({ error }, { status: 403 });
		return Response.json({
			channels: [
				{
					id: "music",
					name: "Music",
					theme: "jelly",
					inputDetails: [{ streamId: "window_11", name: "Deck", pid: 101 }],
					listenerCount: 0,
				},
			],
		});
	});
}

async function renderChannels() {
	const hook = renderHook(() => useChannels([deck]));
	await act(async () => {});
	return hook;
}

it("leaves microphone failures to the picker that reports them", async () => {
	hostRefusing("start-microphone", "Allow microphone access.");
	const { result } = await renderChannels();
	await act(() =>
		expect(result.current.addMicrophone("music", microphone)).rejects.toThrow(
			"Allow microphone access.",
		),
	);
	expect(result.current.error).toBeNull();
});

it("leaves capture device failures to the settings that report them", async () => {
	hostRefusing("start-device", "Device is busy.");
	const { result } = await renderChannels();
	await act(() =>
		expect(
			result.current.setInputDevice("music", "window_11", microphone, 1),
		).rejects.toThrow("Device is busy."),
	);
	expect(result.current.error).toBeNull();
});

it("reports channel command failures in the banner", async () => {
	hostRefusing("channel-command", "Channel no longer exists.");
	const { result } = await renderChannels();
	await act(async () => result.current.renameChannel("music", "Dance"));
	expect(result.current.error).toBe("Channel no longer exists.");
});

it("waits as long as the host does for a macOS permission prompt", async () => {
	const timeouts = vi.spyOn(AbortSignal, "timeout");
	vi.mocked(hostFetch).mockImplementation(async () =>
		Response.json({
			listenerCount: 0,
			channels: [
				{
					id: "music",
					name: "Music",
					theme: "jelly",
					inputDetails: [],
					listenerCount: 0,
				},
			],
		}),
	);
	const { result } = renderHook(() => useChannels([]));
	await act(async () => undefined);
	timeouts.mockClear();

	await act(() => result.current.addMicrophone("music", microphone));

	const hostPromptTimeoutMs = 60_000;
	expect(timeouts.mock.calls[0][0]).toBeGreaterThan(hostPromptTimeoutMs);
});
