import type { ChannelInput } from "../../../shared/channel-input";

function inputSourceId(input: ChannelInput) {
	return input.sourceId ?? input.streamId;
}

export function findInput(inputs: ChannelInput[], sourceId: string) {
	return inputs.find((input) => inputSourceId(input) === sourceId);
}
