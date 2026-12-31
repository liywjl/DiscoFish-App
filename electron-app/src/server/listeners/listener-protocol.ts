import type WebSocket from "ws";
import { z } from "zod";
import { encodeControlMessage } from "../../shared/listener-messages";
import type { DebugTones } from "../audio/debug-tone-session";
import { getTimelineKey } from "../audio/timeline/timeline";
import { parseJsonRecord } from "../http/json-record";
import type { ChannelState } from "../server-state";
import { sendSnapshot, sendStateChange } from "./backpressure";
import { pickSubscriptionCodec } from "./codec-negotiation";
import type { ListenerSession, ListenerSessions } from "./listener-sessions";

const looseNumber = z
	.unknown()
	.optional()
	.transform((value) => Number(value));

const listenerMessageSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("clock_sync_request"),
		clientTimeMs: looseNumber,
	}),
	z.object({
		type: z.literal("subscribe_debug_tone"),
		frequencyHz: looseNumber,
		gain: looseNumber,
		durationMs: looseNumber,
	}),
	z.object({
		type: z.literal("subscribe"),
		channelId: z.string(),
		codecs: z.unknown().optional(),
	}),
	z.object({ type: z.literal("unsubscribe") }),
]);

export type ListenerMessage = z.infer<typeof listenerMessageSchema>;
type SubscribeMessage = Extract<ListenerMessage, { type: "subscribe" }>;
type DebugToneMessage = Extract<
	ListenerMessage,
	{ type: "subscribe_debug_tone" }
>;

type ListenerProtocolDeps = {
	sessions: Pick<ListenerSessions, "attach" | "detach">;
	debugTones: Pick<DebugTones, "start" | "stop">;
	findChannel(channelId: string): ChannelState | undefined;
	isOpusReady(timelineKey: string): boolean;
	scheduleListenerCountBroadcast(): void;
};

function subscriptionUnavailableMessage(channelId: string): string {
	return encodeControlMessage({
		type: "server_error",
		code: "subscription_unavailable",
		message: "That channel is no longer available. Pick another one.",
		channelId,
	});
}

export function parseListenerMessage(
	data: WebSocket.RawData,
): ListenerMessage | null {
	const record = parseJsonRecord(data);
	if (!record) return null;
	try {
		const parsed = listenerMessageSchema.safeParse(record);
		return parsed.success ? parsed.data : null;
	} catch {
		// safeParse doesn't catch its transforms, and JSON like {"toString":null}
		// makes String() throw. Anyone who can reach this socket can send that, so
		// it must not reach the socket's message handler, where it ends the process.
		return null;
	}
}

function replyToClockSync(ws: WebSocket, clientTimeMs: number) {
	sendSnapshot(
		ws,
		encodeControlMessage({
			type: "clock_sync_response",
			clientTimeMs,
			serverTimeMs: performance.now(),
		}),
	);
}

export function createListenerProtocol({
	sessions,
	debugTones,
	findChannel,
	isOpusReady,
	scheduleListenerCountBroadcast,
}: ListenerProtocolDeps) {
	function switchChannel(
		ws: WebSocket,
		{ channelId, codecs }: SubscribeMessage,
	) {
		debugTones.stop(ws);
		const wasSubscribed = sessions.detach(ws);
		const channel = findChannel(channelId);
		if (!channel) {
			sendStateChange(ws, subscriptionUnavailableMessage(channelId));
			if (wasSubscribed) scheduleListenerCountBroadcast();
			return;
		}
		const codec = pickSubscriptionCodec(codecs, () =>
			isOpusReady(getTimelineKey("channel", channelId)),
		);
		sessions.attach(ws, channel, codec);
		sendStateChange(
			ws,
			encodeControlMessage({
				type: "subscribed",
				channelId,
				channelName: channel.name,
				codec,
			}),
		);
		scheduleListenerCountBroadcast();
	}

	function playDebugTone(
		ws: WebSocket,
		session: ListenerSession,
		request: DebugToneMessage,
	) {
		sessions.detach(ws);
		debugTones.start(ws, session, request);
		scheduleListenerCountBroadcast();
	}

	function stopListening(ws: WebSocket) {
		debugTones.stop(ws);
		sessions.detach(ws);
		scheduleListenerCountBroadcast();
	}

	function carryOut(
		ws: WebSocket,
		session: ListenerSession,
		message: ListenerMessage,
	) {
		switch (message.type) {
			case "clock_sync_request":
				replyToClockSync(ws, message.clientTimeMs);
				return;
			case "subscribe":
				switchChannel(ws, message);
				return;
			case "subscribe_debug_tone":
				playDebugTone(ws, session, message);
				return;
			case "unsubscribe":
				stopListening(ws);
		}
	}

	return {
		handle(ws: WebSocket, session: ListenerSession, data: WebSocket.RawData) {
			const message = parseListenerMessage(data);
			if (!message) return;
			try {
				carryOut(ws, session, message);
			} catch (error) {
				console.warn("[server] listener message failed:", error);
			}
		},
	};
}
