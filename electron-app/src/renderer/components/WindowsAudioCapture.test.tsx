import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WindowsAudioCapture } from "./WindowsAudioCapture";

class FakeWebSocket {
	static readonly OPEN = 1;
	static instances: FakeWebSocket[] = [];
	readyState = FakeWebSocket.OPEN;
	binaryType = "blob";
	onmessage: ((event: { data: unknown }) => void) | null = null;
	onclose: (() => void) | null = null;
	send = vi.fn();
	close = vi.fn();

	constructor(readonly url: string) {
		FakeWebSocket.instances.push(this);
	}
}

function connectedSocket() {
	return waitFor(() => {
		expect(FakeWebSocket.instances).toHaveLength(1);
		return FakeWebSocket.instances[0];
	});
}

beforeEach(() => {
	FakeWebSocket.instances = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
	vi.stubGlobal("audioStreamer", {
		controlToken: "token value",
		systemInfo: async () => ({ platform: "win32" }),
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("WindowsAudioCapture", () => {
	it("connects to the capture endpoint on the page's own host", async () => {
		render(<WindowsAudioCapture />);

		const socket = await connectedSocket();
		const url = new URL(socket.url);
		expect(url.protocol).toBe("ws:");
		expect(url.host).toBe(window.location.host);
		expect(url.pathname).toBe("/api/audio-input");
		expect(url.searchParams.get("token")).toBe("token value");
	});

	it("ignores malformed helper messages and keeps answering", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		render(<WindowsAudioCapture />);
		const socket = await connectedSocket();

		socket.onmessage?.({ data: "{not json" });
		socket.onmessage?.({ data: '{"type":"list_windows","requestId":"r1"}' });

		expect(warn).toHaveBeenCalledOnce();
		expect(JSON.parse(socket.send.mock.calls[0][0])).toMatchObject({
			type: "answer",
			requestId: "r1",
			windows: [{ windowID: 1, ownerAppName: "System Audio" }],
		});
	});

	it("tells the host when capture is stopped while starting", async () => {
		let resolveMedia: (media: MediaStream) => void = () => undefined;
		const media = new Promise<MediaStream>((resolve) => {
			resolveMedia = resolve;
		});
		vi.stubGlobal("navigator", {
			...navigator,
			mediaDevices: { getDisplayMedia: () => media },
		});
		render(<WindowsAudioCapture />);
		const socket = await connectedSocket();

		socket.onmessage?.({ data: '{"type":"start_capture","requestId":"r2"}' });
		socket.onmessage?.({ data: '{"type":"stop_capture"}' });
		const track = { stop: vi.fn() };
		resolveMedia({
			getVideoTracks: () => [track],
			getAudioTracks: () => [track],
			getTracks: () => [track, track],
		} as unknown as MediaStream);
		await new Promise((resolve) => setTimeout(resolve, 10));

		const sent = socket.send.mock.calls.map(([message]) => JSON.parse(message));
		expect(sent).toEqual([
			{
				type: "answer",
				requestId: "r2",
				code: "windows_loopback_failed",
				error: "System audio capture was stopped before it started.",
			},
		]);
	});
});
