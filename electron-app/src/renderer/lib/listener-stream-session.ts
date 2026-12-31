import type { ControlMessage } from "../../shared/listener-messages";
import {
	decodeTimelineAudioPacket,
	isTimelineAudioPacket,
	type TimelineAudioPacket,
} from "../../shared/timeline-protocol";
import type { StreamEvent } from "./listener-stream-protocol";
import {
	type OpusFrameDecoder,
	OpusStreamDecoder,
} from "./opus-stream-decoder";
import { parseControlMessage } from "./ws";

const SOCKET_OPEN = 1;
export const CLOCK_SYNC_INTERVAL_MS = 2500;
// Sockets on a network that has gone away stay open until TCP gives up, which
// takes minutes, and browsers offer no ping. Clock replies are the heartbeat.
export const SOCKET_STALL_TIMEOUT_MS = 8000;
// A phone's socket opens through a tunnel that may still be dialling the host,
// and retrying sooner would only start that dial again.
export const SOCKET_CONNECT_TIMEOUT_MS = 30_000;
const STALLED_SOCKET_CLOSE_CODE = 4408;

export interface StreamSocket {
	binaryType: BinaryType;
	readonly readyState: number;
	onopen: ((event: Event) => void) | null;
	onmessage: ((event: MessageEvent) => void) | null;
	onclose: ((event: CloseEvent) => void) | null;
	onerror: ((event: Event) => void) | null;
	send(data: string): void;
	close(): void;
}

export interface ListenerStreamSessionOptions {
	url: string;
	emit: (event: StreamEvent) => void;
	now: () => number;
	createSocket?: (url: string) => StreamSocket;
	createDecoder?: () => OpusFrameDecoder;
}

export interface ListenerStreamSession {
	readonly isOpen: boolean;
	send(message: string): void;
	stopDecoding(): void;
	close(): void;
}

function createWebSocket(url: string): StreamSocket {
	return new WebSocket(url);
}

function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isOpusSubscription(message: ControlMessage): boolean {
	return message.type === "subscribed" && message.codec === "opus";
}

function decodeValidPacket(data: ArrayBuffer): TimelineAudioPacket | null {
	try {
		return decodeTimelineAudioPacket(data);
	} catch (error) {
		console.warn("[listener-stream] Dropping invalid audio packet:", error);
		return null;
	}
}

export function openListenerStreamSession(
	options: ListenerStreamSessionOptions,
): ListenerStreamSession {
	const { emit, now } = options;
	const socket = (options.createSocket ?? createWebSocket)(options.url);
	socket.binaryType = "arraybuffer";
	let decoder: OpusStreamDecoder | null = null;
	let clockSyncTimer: ReturnType<typeof setInterval> | null = null;
	const openedAtMs = now();
	let awaitingSocketSinceMs: number | null = null;

	const isOpen = () => socket.readyState === SOCKET_OPEN;

	function stopDecoding() {
		decoder?.destroy();
		decoder = null;
	}

	function startDecoding() {
		stopDecoding();
		decoder = new OpusStreamDecoder({
			createDecoder: options.createDecoder,
			onDecoded: (pcm, metadata) =>
				emit({ type: "audio", audio: pcm.buffer, metadata }),
			onError: (error) =>
				emit({ type: "codec_failed", reason: describeError(error) }),
		});
	}

	function sendClockSync() {
		if (!isOpen()) return;
		awaitingSocketSinceMs ??= now();
		socket.send(
			JSON.stringify({ type: "clock_sync_request", clientTimeMs: now() }),
		);
	}

	function hasStalled() {
		if (!isOpen()) return now() - openedAtMs >= SOCKET_CONNECT_TIMEOUT_MS;
		return (
			awaitingSocketSinceMs !== null &&
			now() - awaitingSocketSinceMs >= SOCKET_STALL_TIMEOUT_MS
		);
	}

	function abandonStalledSocket() {
		release();
		emit({ type: "closed", code: STALLED_SOCKET_CLOSE_CODE });
	}

	function superviseSocket() {
		if (hasStalled()) abandonStalledSocket();
		else sendClockSync();
	}

	function stopClockSync() {
		if (clockSyncTimer) clearInterval(clockSyncTimer);
		clockSyncTimer = null;
	}

	function followSubscribedCodec(message: ControlMessage) {
		if (message.type !== "subscribed") return;
		if (isOpusSubscription(message)) {
			startDecoding();
		} else {
			stopDecoding();
		}
	}

	function handleControl(data: string, receivedAtMs: number) {
		const message = parseControlMessage(data);
		if (!message) {
			console.warn("[listener-stream] Ignoring malformed control message");
			return;
		}
		if (message.type === "clock_sync_response") {
			emit({
				type: "clock_sample",
				sample: {
					clientSentAtMs: message.clientTimeMs,
					clientReceivedAtMs: receivedAtMs,
					serverTimeMs: message.serverTimeMs,
				},
			});
			return;
		}
		followSubscribedCodec(message);
		emit({ type: "control", message });
	}

	function handlePacket(packet: TimelineAudioPacket) {
		if (packet.metadata.codec === "opus") {
			decoder?.push(packet.audioData, packet.metadata);
			return;
		}
		emit({ type: "audio", audio: packet.audioData, metadata: packet.metadata });
	}

	function handleAudio(data: ArrayBuffer) {
		if (!isTimelineAudioPacket(data)) {
			emit({ type: "audio", audio: data });
			return;
		}
		const packet = decodeValidPacket(data);
		if (packet) handlePacket(packet);
	}

	function handleMessage(data: unknown, receivedAtMs: number) {
		if (typeof data === "string") {
			handleControl(data, receivedAtMs);
			return;
		}
		if (data instanceof ArrayBuffer) handleAudio(data);
	}

	function release() {
		socket.onopen = null;
		socket.onmessage = null;
		socket.onclose = null;
		socket.onerror = null;
		stopClockSync();
		stopDecoding();
		socket.close();
	}

	clockSyncTimer = setInterval(superviseSocket, CLOCK_SYNC_INTERVAL_MS);
	socket.onopen = () => {
		awaitingSocketSinceMs = null;
		sendClockSync();
		emit({ type: "open" });
	};
	socket.onmessage = (event) => {
		awaitingSocketSinceMs = null;
		handleMessage(event.data, now());
	};
	socket.onclose = (event) => {
		stopClockSync();
		stopDecoding();
		emit({ type: "closed", code: event.code });
	};
	socket.onerror = () => emit({ type: "error" });

	return {
		get isOpen() {
			return isOpen();
		},
		send(message) {
			if (isOpen()) socket.send(message);
		},
		stopDecoding,
		close: release,
	};
}
