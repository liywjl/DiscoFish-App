import type WebSocket from "ws";

export type JsonRecord = Record<string, unknown>;

export function isJsonRecord(value: unknown): value is JsonRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJsonRecord(data: WebSocket.RawData): JsonRecord | null {
	try {
		const parsed: unknown = JSON.parse(data.toString());
		return isJsonRecord(parsed) ? parsed : null;
	} catch {
		return null;
	}
}
