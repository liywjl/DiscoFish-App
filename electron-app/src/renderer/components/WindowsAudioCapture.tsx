import { useEffect } from "react";
import { useSystemInfo } from "../hooks/useSystemInfo";
import { hostSocketUrl } from "../lib/host-api";
import {
	CaptureCancelledError,
	createLoopbackCapture,
	type HelperMessage,
	type LoopbackCapture,
	parseHelperMessage,
	SYSTEM_AUDIO_ID,
	SYSTEM_AUDIO_NAME,
} from "../lib/windows-loopback-capture";

const RECONNECT_DELAY_MS = 500;

function sendJson(socket: WebSocket, message: Record<string, unknown>) {
	if (socket.readyState !== WebSocket.OPEN) return;
	socket.send(JSON.stringify(message));
}

async function startAndReport(
	socket: WebSocket,
	capture: LoopbackCapture,
	requestId: string | undefined,
) {
	try {
		await capture.start();
		sendJson(socket, { type: "capture_started", requestId });
	} catch (error) {
		// The host asked for this: there's nothing to tell every listener about.
		if (error instanceof CaptureCancelledError) return;
		sendJson(socket, {
			type: "capture_error",
			requestId,
			code: "windows_loopback_failed",
			error:
				error instanceof Error ? error.message : "System audio capture failed.",
		});
	}
}

async function handleHelperMessage(
	socket: WebSocket,
	capture: LoopbackCapture,
	message: HelperMessage,
) {
	switch (message.type) {
		case "list_apps":
			sendJson(socket, {
				type: "apps_list",
				requestId: message.requestId,
				apps: [{ pid: SYSTEM_AUDIO_ID, name: SYSTEM_AUDIO_NAME }],
			});
			return;
		case "list_windows":
			sendJson(socket, {
				type: "windows_list",
				requestId: message.requestId,
				windows: [
					{
						windowID: SYSTEM_AUDIO_ID,
						title: "Everything playing on this computer",
						ownerPID: SYSTEM_AUDIO_ID,
						ownerAppName: SYSTEM_AUDIO_NAME,
					},
				],
			});
			return;
		case "start_window_capture":
		case "start_capture":
			await startAndReport(socket, capture, message.requestId);
			return;
		case "stop_capture":
			await capture.stop();
	}
}

export function WindowsAudioCapture() {
	const isWindowsHost = useSystemInfo()?.platform === "win32";
	useEffect(() => {
		if (!isWindowsHost) return;
		let socket: WebSocket | null = null;
		let cancelled = false;
		let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
		const capture = createLoopbackCapture({
			sendJson: (message) => {
				if (socket) sendJson(socket, message);
			},
			sendFrame: (frame) => {
				if (socket?.readyState === WebSocket.OPEN) socket.send(frame);
			},
		});

		function connect() {
			const audioInputUrl = hostSocketUrl("/api/audio-input");
			if (cancelled || !audioInputUrl) return;
			const current = new WebSocket(audioInputUrl);
			socket = current;
			current.binaryType = "arraybuffer";
			current.onmessage = (event) => {
				if (typeof event.data !== "string") return;
				const message = parseHelperMessage(event.data);
				if (!message) {
					console.warn("[WindowsAudioCapture] Ignoring malformed message");
					return;
				}
				void handleHelperMessage(current, capture, message);
			};
			current.onclose = () => {
				void capture.stop();
				if (cancelled) return;
				reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
			};
		}

		connect();
		return () => {
			cancelled = true;
			clearTimeout(reconnectTimer);
			void capture.stop();
			socket?.close();
		};
	}, [isWindowsHost]);

	return null;
}
