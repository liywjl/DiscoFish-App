import type { ChannelInput } from "../../shared/channel-input";
import type { ChannelState } from "../server-state";

function hasInput(channel: ChannelState, streamId: string): boolean {
	return channel.inputs.some((input) => input.streamId === streamId);
}

export function channelsWithInput(
	channels: Map<string, ChannelState>,
	streamId: string,
): ChannelState[] {
	return [...channels.values()].filter((channel) =>
		hasInput(channel, streamId),
	);
}

export function streamIdsOf(channel: ChannelState): string[] {
	return channel.inputs.map((input) => input.streamId);
}

export function saveInput(channel: ChannelState, input: ChannelInput) {
	if (!hasInput(channel, input.streamId)) {
		channel.inputs.push(input);
		return;
	}
	channel.inputs = channel.inputs.map((existing) =>
		existing.streamId === input.streamId ? input : existing,
	);
}

export function removeInput(channel: ChannelState, streamId: string) {
	channel.inputs = channel.inputs.filter(
		(input) => input.streamId !== streamId,
	);
}
