import type { ChannelInput } from "../../shared/channel-input";
import type { ChannelState } from "../server-state";

export function testInput(streamId: string): ChannelInput {
	return { streamId, name: streamId, pid: 1 };
}

export function testChannel(
	id: string,
	streamIds: string[] = [],
): ChannelState {
	return {
		id,
		name: id,
		theme: "jelly",
		inputs: streamIds.map(testInput),
		clients: new Set(),
	};
}
