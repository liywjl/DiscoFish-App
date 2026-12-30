import type WebSocket from "ws";
import type {
	TimelineAudioCodec,
	TimelineKind,
} from "../../../shared/timeline-protocol";
import { getTimelineKey } from "./timeline";

export type ListenerSession = {
	id: string;
	ip?: string;
	connectedAt: number;
	channelId?: string;
	streamId?: string;
	audioCodec?: TimelineAudioCodec;
	debugToneId?: string;
	lastPingSentAt?: number;
	lastPongAt?: number;
	lastRttMs?: number;
};

export type ListenerAudience = {
	kind: TimelineKind;
	id: string;
	clients: Set<WebSocket>;
};

export type ListenerReport = {
	id: string;
	ip?: string;
	streamId?: string;
	channelId?: string;
	connectedAt: number;
	lastRttMs?: number;
	lastPongAt?: number;
};

type AudienceLookup = (
	kind: TimelineKind,
	id: string,
) => Set<WebSocket> | undefined;

const DEBUG_TONE_STREAM_LABEL = "debug_tone";

function createSessionId(now: number) {
	return `u_${Math.random().toString(16).slice(2)}_${now.toString(16)}`;
}

function subscribedTimelineKey(session: ListenerSession): string | undefined {
	if (session.channelId) return getTimelineKey("channel", session.channelId);
	if (session.streamId) return getTimelineKey("stream", session.streamId);
	return undefined;
}

function isListening(session: ListenerSession): boolean {
	return Boolean(session.channelId || session.streamId || session.debugToneId);
}

function reportedStreamId(session: ListenerSession): string | undefined {
	if (session.debugToneId) return DEBUG_TONE_STREAM_LABEL;
	return session.streamId;
}

export class ListenerSessions {
	private readonly sessions = new Map<WebSocket, ListenerSession>();
	private readonly opusSubscriberCounts = new Map<string, number>();

	constructor(
		private readonly findAudience: AudienceLookup,
		private readonly onOpusUnheard: (timelineKey: string) => void = () => {},
	) {}

	get size(): number {
		return this.sessions.size;
	}

	open(ws: WebSocket, ip: string | undefined): ListenerSession {
		const connectedAt = Date.now();
		const session = { id: createSessionId(connectedAt), connectedAt, ip };
		this.sessions.set(ws, session);
		return session;
	}

	get(ws: WebSocket): ListenerSession | undefined {
		return this.sessions.get(ws);
	}

	close(ws: WebSocket): boolean {
		const wasSubscribed = this.detach(ws);
		this.sessions.delete(ws);
		return wasSubscribed;
	}

	attach(ws: WebSocket, audience: ListenerAudience, codec: TimelineAudioCodec) {
		const session = this.sessions.get(ws);
		if (!session) return;
		audience.clients.add(ws);
		if (audience.kind === "channel") session.channelId = audience.id;
		else session.streamId = audience.id;
		session.audioCodec = codec;
		if (codec === "opus")
			this.countOpusSubscriber(getTimelineKey(audience.kind, audience.id), 1);
	}

	detach(ws: WebSocket): boolean {
		const session = this.sessions.get(ws);
		if (!session) return false;
		const { channelId, streamId } = session;
		const timelineKey = subscribedTimelineKey(session);
		if (timelineKey && session.audioCodec === "opus")
			this.countOpusSubscriber(timelineKey, -1);
		if (channelId) this.findAudience("channel", channelId)?.delete(ws);
		if (streamId) this.findAudience("stream", streamId)?.delete(ws);
		session.channelId = undefined;
		session.streamId = undefined;
		session.audioCodec = undefined;
		return Boolean(channelId || streamId);
	}

	receivesOpus(ws: WebSocket): boolean {
		return this.sessions.get(ws)?.audioCodec === "opus";
	}

	hasOpusSubscribers(timelineKey: string): boolean {
		return (this.opusSubscriberCounts.get(timelineKey) ?? 0) > 0;
	}

	listeningCount(): number {
		let count = 0;
		for (const session of this.sessions.values()) {
			if (isListening(session)) count++;
		}
		return count;
	}

	describe(): ListenerReport[] {
		return Array.from(this.sessions.values(), (session) => ({
			id: session.id,
			ip: session.ip,
			streamId: reportedStreamId(session),
			channelId: session.channelId,
			connectedAt: session.connectedAt,
			lastRttMs: session.lastRttMs,
			lastPongAt: session.lastPongAt,
		}));
	}

	private countOpusSubscriber(timelineKey: string, change: 1 | -1) {
		const count = (this.opusSubscriberCounts.get(timelineKey) ?? 0) + change;
		if (count > 0) {
			this.opusSubscriberCounts.set(timelineKey, count);
			return;
		}
		this.opusSubscriberCounts.delete(timelineKey);
		this.onOpusUnheard(timelineKey);
	}
}
