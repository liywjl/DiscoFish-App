import type { HostChannel, StreamInfo } from "../../shared/host-payloads";
import {
	type ChannelInfo,
	encodeControlMessage,
} from "../../shared/listener-messages";
import { AUDIO_CONFIG } from "../audio/audio-config";
import type { ChannelState, ServerState, StreamState } from "../server-state";
import { streamIdsOf } from "./channel-inputs";

export function listStreams(streams: Map<string, StreamState>): StreamInfo[] {
	return Array.from(streams.values()).map((s) => ({
		id: s.id,
		appName: s.appName,
		appPid: s.appPid,
	}));
}

function describeChannel(channel: ChannelState) {
	return {
		id: channel.id,
		name: channel.name,
		theme: channel.theme,
		listenerCount: channel.clients.size,
		inputs: channel.inputs.map((input) => input.name),
		streamIds: streamIdsOf(channel),
	};
}

export function describeForHost(channel: ChannelState): HostChannel {
	return { ...describeChannel(channel), inputDetails: channel.inputs };
}

export function listForListeners({
	streams,
	channels,
}: Pick<ServerState, "streams" | "channels">): ChannelInfo[] {
	return Array.from(channels.values(), (channel) => {
		const described = describeChannel(channel);
		const activeStreamIds = described.streamIds.filter((id) => streams.has(id));
		return { ...described, streamIds: activeStreamIds };
	});
}

export function channelsMessage(
	state: Pick<ServerState, "streams" | "channels">,
): string {
	return encodeControlMessage({
		type: "channels",
		channels: listForListeners(state),
		config: AUDIO_CONFIG,
	});
}
