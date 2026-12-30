import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SILENT_AUDIO_LEVELS } from "../lib/audio-levels";
import { useChannelAudioLevels } from "./useChannelAudioLevels";

class FakeWebSocket {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static instances: FakeWebSocket[] = [];
	readyState = FakeWebSocket.OPEN;
	onopen: (() => void) | null = null;
	onmessage: ((event: { data: unknown }) => void) | null = null;
	onclose: (() => void) | null = null;
	close = vi.fn();

	constructor(readonly url: string) {
		FakeWebSocket.instances.push(this);
	}

	push(levels: object) {
		this.onmessage?.({
			data: JSON.stringify({ type: "audio_levels", ...levels }),
		});
	}
}

const reading = {
	streamLevels: { source: 100 },
	streamFrequencyBands: { source: [10, 20, 30, 40, 50, 60] },
};
const latestSocket = () => FakeWebSocket.instances.at(-1) as FakeWebSocket;

function setHidden(hidden: boolean) {
	vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
	act(() => document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
	FakeWebSocket.instances = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
	vi.stubGlobal("audioStreamer", { controlToken: "launch token" });
	vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("subscribes to the authenticated host events socket", () => {
	renderHook(useChannelAudioLevels);
	const url = new URL(latestSocket().url);
	expect(url.pathname).toBe("/api/host/events-ws");
	expect(url.searchParams.get("token")).toBe("launch token");
});

it("stays silent without a control token", () => {
	vi.stubGlobal("audioStreamer", undefined);
	const { result } = renderHook(useChannelAudioLevels);
	expect(FakeWebSocket.instances).toHaveLength(0);
	expect(result.current.current).toBe(SILENT_AUDIO_LEVELS);
});

it("updates pushed readings without re-rendering the subscriber", () => {
	let renders = 0;
	const { result } = renderHook(() => {
		renders++;
		return useChannelAudioLevels();
	});
	const settled = renders;
	act(() => latestSocket().push(reading));
	expect(result.current.current).toEqual(reading);
	act(() => latestSocket().push({ ...reading, streamLevels: { source: 42 } }));
	expect(result.current.current.streamLevels.source).toBe(42);
	expect(renders).toBe(settled);
});

it("falls silent when the socket drops", () => {
	vi.useFakeTimers();
	const { result } = renderHook(useChannelAudioLevels);
	act(() => latestSocket().push(reading));
	act(() => latestSocket().onclose?.());
	expect(result.current.current).toBe(SILENT_AUDIO_LEVELS);
});

it("disconnects while hidden and resubscribes when visible", () => {
	const { result } = renderHook(useChannelAudioLevels);
	const first = latestSocket();
	act(() => first.push(reading));
	setHidden(true);
	expect(first.close).toHaveBeenCalledOnce();
	expect(result.current.current).toBe(SILENT_AUDIO_LEVELS);
	setHidden(false);
	expect(FakeWebSocket.instances).toHaveLength(2);
});

it("closes the socket on unmount", () => {
	const { unmount } = renderHook(useChannelAudioLevels);
	const socket = latestSocket();
	unmount();
	expect(socket.close).toHaveBeenCalledOnce();
});
