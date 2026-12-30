import type { WebSocketServer } from "ws";
import type { ChannelInfo, StreamInfo, StreamsMessage } from "../types";
import { sendSnapshot } from "./backpressure";
import type { ChannelState, StreamState } from "./state-types";

export function listStreams(streams: Map<string, StreamState>): StreamInfo[] {
	return Array.from(streams.values()).map((s) => ({
		id: s.id,
		appName: s.appName,
		appPid: s.appPid,
		clientCount: s.clients.size,
	}));
}

export function listChannels(
	channels: Map<string, ChannelState>,
	streams: Map<string, StreamState>,
): ChannelInfo[] {
	return Array.from(channels.values()).map((ch) => {
		const activeStreamIds = ch.streamIds.filter((sid) => streams.has(sid));
		return {
			id: ch.id,
			name: ch.name,
			color: ch.color,
			theme: ch.theme,
			inputs: ch.inputs,
			streamIds: activeStreamIds,
			listenerCount: ch.clients.size,
		};
	});
}

export function broadcastStreams(
	wssClients: WebSocketServer,
	streams: Map<string, StreamState>,
	channels: Map<string, ChannelState>,
	audioConfig: { sampleRate: number; channels: number },
) {
	const msg: StreamsMessage = {
		type: "streams",
		streams: listStreams(streams),
		channels: listChannels(channels, streams),
		config: audioConfig,
	};
	const payload = JSON.stringify(msg);
	wssClients.clients.forEach((client) => {
		sendSnapshot(client, payload);
	});
}
