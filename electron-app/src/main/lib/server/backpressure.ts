import WebSocket from "ws";

const MEBIBYTE = 1024 * 1024;
export const WS_BACKPRESSURE_SOFT_LIMIT_BYTES = 1 * MEBIBYTE;
export const WS_BACKPRESSURE_HARD_LIMIT_BYTES = 8 * MEBIBYTE;

function canQueue(client: WebSocket): boolean {
	if (client.readyState !== WebSocket.OPEN) return false;
	if (client.bufferedAmount > WS_BACKPRESSURE_HARD_LIMIT_BYTES) {
		client.terminate();
		return false;
	}
	return true;
}

export function sendStateChange(client: WebSocket, payload: string) {
	if (!canQueue(client)) return;
	client.send(payload);
}

export function sendSnapshot(client: WebSocket, payload: string) {
	if (!canQueue(client)) return;
	if (client.bufferedAmount > WS_BACKPRESSURE_SOFT_LIMIT_BYTES) return;
	client.send(payload);
}
