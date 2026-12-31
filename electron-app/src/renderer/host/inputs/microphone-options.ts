import {
	type ChannelInput,
	microphoneSourceId,
} from "../../../shared/channel-input";
import type {
	AudioInputDevice,
	MicrophoneSource,
} from "../../../shared/recorder-messages";
import { MAX_DEVICE_INPUT_CHANNELS } from "./device-capture";

export type MicrophoneOption = {
	id: string;
	name: string;
	channel: number;
	device?: AudioInputDevice;
	selected?: ChannelInput;
};

type MicrophoneInput = ChannelInput & { source: MicrophoneSource };

export type MicrophoneActivity = {
	pendingId: string | null;
	activeStreamIds: string[];
};

function isMicrophoneInput(input: ChannelInput): input is MicrophoneInput {
	return input.source?.kind === "microphone";
}

function deviceOptions(
	device: AudioInputDevice,
	inputs: ChannelInput[],
): MicrophoneOption[] {
	const channelCount = Math.min(device.channelCount, MAX_DEVICE_INPUT_CHANNELS);
	return Array.from({ length: channelCount }, (_, index) => {
		const channel = index + 1;
		const id = microphoneSourceId(device.uid, channel);
		return {
			id,
			device,
			channel,
			name:
				device.channelCount > 1
					? `${device.name} · Input ${channel}`
					: device.name,
			selected: inputs.find((input) => input.sourceId === id),
		};
	});
}

function disconnectedOption(input: MicrophoneInput): MicrophoneOption {
	return {
		id:
			input.sourceId ??
			microphoneSourceId(input.source.deviceUID, input.source.channel),
		name: input.name,
		channel: input.source.channel,
		selected: input,
	};
}

export function microphoneOptions(
	devices: AudioInputDevice[],
	inputs: ChannelInput[],
): MicrophoneOption[] {
	const options = devices.flatMap((device) => deviceOptions(device, inputs));
	const disconnected = inputs
		.filter(isMicrophoneInput)
		.filter((input) => !options.some((option) => option.id === input.sourceId))
		.map(disconnectedOption);
	return [...options, ...disconnected];
}

function isSharing(option: MicrophoneOption, activeStreamIds: string[]) {
	return Boolean(
		option.selected && activeStreamIds.includes(option.selected.streamId),
	);
}

export function canResume(option: MicrophoneOption, activeStreamIds: string[]) {
	return (
		Boolean(option.selected && option.device) &&
		!isSharing(option, activeStreamIds)
	);
}

export function describeMicrophone(
	option: MicrophoneOption,
	{ pendingId, activeStreamIds }: MicrophoneActivity,
) {
	if (pendingId === option.id) return "Waiting for microphone…";
	if (!option.device) return "Disconnected";
	if (!option.selected) return "Mono input";
	if (isSharing(option, activeStreamIds)) return "Sharing audio";
	return "Capture stopped";
}
