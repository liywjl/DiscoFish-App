export type StreamInfo = {
	id: string;
	appName: string;
	appPid: number;
	clientCount: number;
};

export type ChannelInfo = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputs: string[];
	streamIds: string[];
	listenerCount: number;
};

type ServerConfig = {
	sampleRate: number;
	channels: number;
};

type ServerErrorMessage = {
	type: "server_error";
	code: string;
	message: string;
	channelId?: string;
	streamId?: string;
};

export type DebugToneOptions = {
	frequencyHz?: number;
	gain?: number;
	durationMs?: number;
};

export type AudioDataCallback = (
	ab: ArrayBuffer,
	timeline?: TimelineAudioMetadata,
) => void;

export type ControlMessage =
	| { type: "listener_settings"; animatedThemes: boolean }
	| {
			type: "streams";
			streams: StreamInfo[];
			channels: ChannelInfo[];
			config?: ServerConfig;
	  }
	| {
			type: "subscribed";
			streamId?: string;
			channelId?: string;
			appName?: string;
			channelName?: string;
			/** Codec the server negotiated for this subscription (default pcm). */
			codec?: string;
	  }
	| { type: "stream_ended"; streamId: string }
	| ClockSyncRequestMessage
	| ClockSyncResponseMessage
	| ServerErrorMessage;

type ControlMessageType = ControlMessage["type"];
type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function isOptionalString(value: unknown) {
	return value === undefined || typeof value === "string";
}

function isServerConfig(value: unknown) {
	return (
		isJsonObject(value) &&
		isFiniteNumber(value.sampleRate) &&
		isFiniteNumber(value.channels)
	);
}

const CONTROL_MESSAGE_VALIDATORS: Record<
	ControlMessageType,
	(message: JsonObject) => boolean
> = {
	listener_settings: (message) => typeof message.animatedThemes === "boolean",
	streams: (message) =>
		Array.isArray(message.streams) &&
		Array.isArray(message.channels) &&
		(message.config === undefined || isServerConfig(message.config)),
	subscribed: (message) =>
		isOptionalString(message.streamId) &&
		isOptionalString(message.channelId) &&
		isOptionalString(message.appName) &&
		isOptionalString(message.channelName) &&
		isOptionalString(message.codec),
	stream_ended: (message) => typeof message.streamId === "string",
	clock_sync_request: (message) => isFiniteNumber(message.clientTimeMs),
	clock_sync_response: (message) =>
		isFiniteNumber(message.clientTimeMs) &&
		isFiniteNumber(message.serverTimeMs),
	server_error: (message) =>
		typeof message.code === "string" &&
		typeof message.message === "string" &&
		isOptionalString(message.channelId) &&
		isOptionalString(message.streamId),
};

function isControlMessageType(type: unknown): type is ControlMessageType {
	return (
		typeof type === "string" && Object.hasOwn(CONTROL_MESSAGE_VALIDATORS, type)
	);
}

export function parseControlMessage(data: string): ControlMessage | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(data);
	} catch {
		return null;
	}
	if (!isJsonObject(parsed) || !isControlMessageType(parsed.type)) return null;
	const isValid = CONTROL_MESSAGE_VALIDATORS[parsed.type](parsed);
	return isValid ? (parsed as ControlMessage) : null;
}

export function makeWsUrl(path: string, port?: number) {
	// Follow the page origin, including Vite's WS proxy, HTTPS default ports,
	// and the mobile P2P bridge. A fixed port bypasses those transports.
	const url = new URL(path, window.location.href);
	url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
	if (port !== undefined) url.port = String(port);
	return url.toString();
}

import type {
	ClockSyncRequestMessage,
	ClockSyncResponseMessage,
	TimelineAudioMetadata,
} from "../../shared/timeline-protocol";
