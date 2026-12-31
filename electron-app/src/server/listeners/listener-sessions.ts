import type WebSocket from "ws";
import type { ListenerConnection } from "../../shared/host-payloads";
import type { TimelineAudioCodec } from "../../shared/timeline-protocol";
import { getTimelineKey } from "../audio/timeline/timeline";
import type { ChannelState } from "../server-state";

export type ListenerSession = {
	id: string;
	ip?: string;
	connectedAt: number;
	channelId?: string;
	audioCodec?: TimelineAudioCodec;
	debugToneId?: string;
	lastPingSentAt?: number;
	lastPongAt?: number;
	lastRttMs?: number;
};

type ListenedChannel = Pick<ChannelState, "id" | "clients">;

type ChannelLookup = (channelId: string) => ListenedChannel | undefined;

function createSessionId(now: number) {
	return `u_${Math.random().toString(16).slice(2)}_${now.toString(16)}`;
}

function isListening(session: ListenerSession): boolean {
	return Boolean(session.channelId || session.debugToneId);
}

export class ListenerSessions {
	private readonly sessions = new Map<WebSocket, ListenerSession>();
	private readonly opusSubscriberCounts = new Map<string, number>();

	constructor(
		private readonly findChannel: ChannelLookup,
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

	attach(ws: WebSocket, channel: ListenedChannel, codec: TimelineAudioCodec) {
		const session = this.sessions.get(ws);
		if (!session) return;
		channel.clients.add(ws);
		session.channelId = channel.id;
		session.audioCodec = codec;
		if (codec === "opus") this.countOpusSubscriber(channel.id, 1);
	}

	detach(ws: WebSocket): boolean {
		const session = this.sessions.get(ws);
		if (!session?.channelId) return false;
		const { channelId, audioCodec } = session;
		if (audioCodec === "opus") this.countOpusSubscriber(channelId, -1);
		this.findChannel(channelId)?.clients.delete(ws);
		session.channelId = undefined;
		session.audioCodec = undefined;
		return true;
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

	describe(): ListenerConnection[] {
		return Array.from(this.sessions.values(), (session) => ({
			id: session.id,
			ip: session.ip,
			channelId: session.channelId,
			connectedAt: session.connectedAt,
			lastRttMs: session.lastRttMs,
			lastPongAt: session.lastPongAt,
		}));
	}

	private countOpusSubscriber(channelId: string, change: 1 | -1) {
		const timelineKey = getTimelineKey("channel", channelId);
		const count = (this.opusSubscriberCounts.get(timelineKey) ?? 0) + change;
		if (count > 0) {
			this.opusSubscriberCounts.set(timelineKey, count);
			return;
		}
		this.opusSubscriberCounts.delete(timelineKey);
		this.onOpusUnheard(timelineKey);
	}
}
