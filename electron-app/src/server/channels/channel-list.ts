import type { StreamInfo } from "../../shared/host-payloads";
import {
	type ChannelInfo,
	encodeControlMessage,
} from "../../shared/listener-messages";
import { AUDIO_CONFIG } from "../audio/audio-config";
import type { ChannelState, ServerState, StreamState } from "../server-state";

export function listStreams(streams: Map<string, StreamState>): StreamInfo[] {
	return Array.from(streams.values()).map((s) => ({
		id: s.id,
		appName: s.appName,
		appPid: s.appPid,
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

export function channelsMessage({
	streams,
	channels,
}: Pick<ServerState, "streams" | "channels">): string {
	return encodeControlMessage({
		type: "channels",
		channels: listChannels(channels, streams),
		config: AUDIO_CONFIG,
	});
}
