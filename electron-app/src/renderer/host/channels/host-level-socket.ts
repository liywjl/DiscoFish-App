import type { AudioLevels } from "../../../shared/host-events";
import { parseAudioLevelsMessage } from "./audio-levels";

export const INITIAL_RECONNECT_DELAY_MS = 250;
export const MAX_RECONNECT_DELAY_MS = 5000;

type LevelSubscriptionOptions = {
	url: string;
	onLevels(levels: AudioLevels): void;
	onDisconnect(): void;
};

export type LevelSubscription = { close(): void };

function nextReconnectDelay(delayMs: number) {
	return Math.min(delayMs * 2, MAX_RECONNECT_DELAY_MS);
}

function closeQuietly(socket: WebSocket) {
	socket.onclose = null;
	socket.onmessage = null;
	if (socket.readyState === WebSocket.CONNECTING)
		socket.onopen = () => socket.close();
	else socket.close();
}

export function subscribeToAudioLevels({
	url,
	onLevels,
	onDisconnect,
}: LevelSubscriptionOptions): LevelSubscription {
	let socket: WebSocket | null = null;
	let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	let delayMs = INITIAL_RECONNECT_DELAY_MS;

	function reconnectLater() {
		socket = null;
		onDisconnect();
		reconnectTimer = setTimeout(connect, delayMs);
		delayMs = nextReconnectDelay(delayMs);
	}

	function receive(event: MessageEvent) {
		if (typeof event.data !== "string") return;
		const levels = parseAudioLevelsMessage(event.data);
		if (levels) onLevels(levels);
	}

	function connect() {
		const current = new WebSocket(url);
		socket = current;
		current.onopen = () => {
			delayMs = INITIAL_RECONNECT_DELAY_MS;
		};
		current.onmessage = receive;
		current.onclose = reconnectLater;
	}

	connect();
	return {
		close() {
			clearTimeout(reconnectTimer);
			if (socket) closeQuietly(socket);
			socket = null;
		},
	};
}
