import { useEffect } from "react";
import { hostSocketUrl } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";
import { useSystemInfo } from "../requests/useSystemInfo";
import {
	createLoopbackCapture,
	type LoopbackCapture,
	parseRecorderMessage,
	type RecorderMessage,
	SYSTEM_AUDIO_SOURCE,
} from "./windows-loopback-capture";

const RECONNECT_DELAY_MS = 500;

function sendJson(socket: WebSocket, message: Record<string, unknown>) {
	if (socket.readyState !== WebSocket.OPEN) return;
	socket.send(JSON.stringify(message));
}

async function startCapture(capture: LoopbackCapture) {
	try {
		return { streamId: await capture.start() };
	} catch (error) {
		return {
			code: "windows_loopback_failed",
			error: errorMessage(error, "System audio capture failed."),
		};
	}
}

async function handleRecorderMessage(
	socket: WebSocket,
	capture: LoopbackCapture,
	{ type, requestId }: RecorderMessage,
) {
	switch (type) {
		case "list_apps":
			sendJson(socket, {
				type: "answer",
				requestId,
				apps: [SYSTEM_AUDIO_SOURCE],
			});
			return;
		case "start_capture":
			sendJson(socket, {
				type: "answer",
				requestId,
				...(await startCapture(capture)),
			});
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
				const message = parseRecorderMessage(event.data);
				if (!message) {
					console.warn("[WindowsAudioCapture] Ignoring malformed message");
					return;
				}
				void handleRecorderMessage(current, capture, message);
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
