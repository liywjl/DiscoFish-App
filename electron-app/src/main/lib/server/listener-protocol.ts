import type WebSocket from "ws";
import { z } from "zod";
import type {
	ClockSyncResponseMessage,
	TimelineAudioCodec,
} from "../../../shared/timeline-protocol";
import type { SubscribedMessage } from "../types";
import { sendSnapshot, sendStateChange } from "./backpressure";
import { offersOpus, pickSubscriptionCodec } from "./codec-negotiation";
import type { DebugTones } from "./debug-tone-session";
import { parseJsonRecord } from "./json-record";
import type {
	ListenerAudience,
	ListenerSession,
	ListenerSessions,
} from "./listener-sessions";
import type { ChannelState, StreamState } from "./state-types";
import { getTimelineKey } from "./timeline";

const looseNumber = z
	.unknown()
	.optional()
	.transform((value) => Number(value));
const optionalIdentifier = z
	.unknown()
	.optional()
	.transform((value) => (value ? String(value) : undefined));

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
		channelId: optionalIdentifier,
		streamId: optionalIdentifier,
		codecs: z.unknown().optional(),
	}),
	z.object({ type: z.literal("unsubscribe") }),
]);

export type ListenerMessage = z.infer<typeof listenerMessageSchema>;
type ListenerMessageOf<Type extends ListenerMessage["type"]> = Extract<
	ListenerMessage,
	{ type: Type }
>;
type SubscribeMessage = ListenerMessageOf<"subscribe">;

type ListenerContext = { ws: WebSocket; session: ListenerSession };
type ListenerHandlers = {
	[Type in ListenerMessage["type"]]: (
		context: ListenerContext,
		message: ListenerMessageOf<Type>,
	) => void;
};

type SubscriptionTarget = {
	audience: ListenerAudience;
	confirmation: SubscribedMessage;
};

type ListenerProtocolDeps = {
	sessions: Pick<ListenerSessions, "attach" | "detach">;
	debugTones: Pick<DebugTones, "start" | "stop">;
	findChannel(channelId: string): ChannelState | undefined;
	findStream(streamId: string): StreamState | undefined;
	isOpusReady(timelineKey: string): boolean;
	scheduleListenerCountBroadcast(): void;
};

function subscriptionUnavailableMessage({
	channelId,
	streamId,
}: SubscribeMessage): string {
	return JSON.stringify({
		type: "server_error",
		code: "subscription_unavailable",
		message: "That channel or stream is no longer available. Pick another one.",
		channelId,
		streamId,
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

function dispatch(
	handlers: ListenerHandlers,
	context: ListenerContext,
	message: ListenerMessage,
) {
	const handle = handlers[message.type] as (
		context: ListenerContext,
		message: ListenerMessage,
	) => void;
	handle(context, message);
}

function replyToClockSync(ws: WebSocket, clientTimeMs: number) {
	const response: ClockSyncResponseMessage = {
		type: "clock_sync_response",
		clientTimeMs,
		serverTimeMs: performance.now(),
	};
	sendSnapshot(ws, JSON.stringify(response));
}

export function createListenerProtocol({
	sessions,
	debugTones,
	findChannel,
	findStream,
	isOpusReady,
	scheduleListenerCountBroadcast,
}: ListenerProtocolDeps) {
	function channelTarget(channelId: string): SubscriptionTarget | null {
		const channel = findChannel(channelId);
		if (!channel) return null;
		return {
			audience: { kind: "channel", id: channelId, clients: channel.clients },
			confirmation: {
				type: "subscribed",
				channelId,
				channelName: channel.name,
			},
		};
	}

	function streamTarget(streamId: string): SubscriptionTarget | null {
		const stream = findStream(streamId);
		if (!stream) return null;
		return {
			audience: { kind: "stream", id: streamId, clients: stream.clients },
			confirmation: { type: "subscribed", streamId, appName: stream.appName },
		};
	}

	// Subscribe to a channel (preferred) or individual stream (legacy support)
	function resolveTarget(message: SubscribeMessage): SubscriptionTarget | null {
		if (message.channelId) return channelTarget(message.channelId);
		if (message.streamId) return streamTarget(message.streamId);
		return null;
	}

	// Codec negotiation: clients may send a preference-ordered `codecs`
	// array. Only touch the (lazily created, per-timeline) opus encoder when
	// opus is actually offered; legacy clients without the field always get
	// pcm v1 framing, exactly as before.
	function negotiateCodec(
		codecs: unknown,
		{ kind, id }: ListenerAudience,
	): TimelineAudioCodec {
		const opusReady =
			offersOpus(codecs) && isOpusReady(getTimelineKey(kind, id));
		return pickSubscriptionCodec(codecs, opusReady);
	}

	function switchSubscription(
		{ ws }: ListenerContext,
		message: SubscribeMessage,
	) {
		debugTones.stop(ws);
		const wasSubscribed = sessions.detach(ws);
		const target = resolveTarget(message);
		if (!target) {
			sendStateChange(ws, subscriptionUnavailableMessage(message));
			if (wasSubscribed) scheduleListenerCountBroadcast();
			return;
		}
		const codec = negotiateCodec(message.codecs, target.audience);
		sessions.attach(ws, target.audience, codec);
		const subscribed: SubscribedMessage = { ...target.confirmation, codec };
		sendStateChange(ws, JSON.stringify(subscribed));
		scheduleListenerCountBroadcast();
	}

	const handlers: ListenerHandlers = {
		clock_sync_request: ({ ws }, message) =>
			replyToClockSync(ws, message.clientTimeMs),
		subscribe_debug_tone: ({ ws, session }, request) => {
			sessions.detach(ws);
			debugTones.start(ws, session, request);
			scheduleListenerCountBroadcast();
		},
		subscribe: switchSubscription,
		unsubscribe: ({ ws }) => {
			debugTones.stop(ws);
			sessions.detach(ws);
			scheduleListenerCountBroadcast();
		},
	};

	return {
		handle(ws: WebSocket, session: ListenerSession, data: WebSocket.RawData) {
			const message = parseListenerMessage(data);
			if (!message) return;
			try {
				dispatch(handlers, { ws, session }, message);
			} catch (error) {
				console.warn("[server] listener message failed:", error);
			}
		},
	};
}
