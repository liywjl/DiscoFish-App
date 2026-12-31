import {
	type ChannelInfo,
	encodeControlMessage,
	type StreamInfo,
} from "../../../shared/listener-messages";
import { AUDIO_CONFIG } from "./audio-config";
import type { ChannelState, ServerState, StreamState } from "./state-types";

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

export function streamsMessage({
	streams,
	channels,
}: Pick<ServerState, "streams" | "channels">): string {
	return encodeControlMessage({
		type: "streams",
		streams: listStreams(streams),
		channels: listChannels(channels, streams),
		config: AUDIO_CONFIG,
	});
}
