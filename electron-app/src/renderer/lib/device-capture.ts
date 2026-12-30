import type {
	AudioInputDevice,
	ChannelInput,
	DeviceCaptureSelection,
} from "../../shared/channel-input";

export const MAX_DEVICE_INPUT_CHANNELS = 256;

export type CaptureChoice = {
	deviceMode: boolean;
	device?: AudioInputDevice;
	pair: number;
};

export function stereoPairStarts(channelCount: number) {
	const pairCount = Math.floor(
		Math.min(channelCount, MAX_DEVICE_INPUT_CHANNELS) / 2,
	);
	return Array.from({ length: pairCount }, (_, index) => index * 2 + 1);
}

function isValidPair(
	device: AudioInputDevice | undefined,
	pair: number,
): device is AudioInputDevice {
	return (
		Boolean(device) && pair >= 1 && pair + 1 <= (device?.channelCount ?? 0)
	);
}

export function hasCaptureChange(
	applied: DeviceCaptureSelection | undefined,
	{ deviceMode, device, pair }: CaptureChoice,
) {
	if (!deviceMode) return Boolean(applied);
	if (!isValidPair(device, pair)) return false;
	return applied?.deviceUID !== device.uid || applied.firstChannel !== pair;
}

export function appliedCaptureKey(sourceId: string, detail?: ChannelInput) {
	const capture = detail?.deviceCapture;
	return [
		sourceId,
		detail?.streamId ?? "unselected",
		capture?.deviceUID ?? "application",
		capture?.firstChannel ?? 0,
	].join(":");
}
