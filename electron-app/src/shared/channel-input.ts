export type ChannelInput = {
	name: string;
	pid: number;
	streamId: string;
	icon?: string;
	sourceId?: string;
	deviceCapture?: DeviceCaptureSelection;
	microphone?: { deviceUID: string; channel: number };
};

export type AudioInputDevice = {
	id: number;
	uid: string;
	name: string;
	channelCount: number;
};
export type DeviceCaptureSelection = {
	deviceUID: string;
	firstChannel: number;
};

export function microphoneSourceId(deviceUID: string, channel = 1): string {
	return `microphone:${deviceUID}:${channel}`;
}

export type MicrophoneAccess =
	| "not-determined"
	| "granted"
	| "denied"
	| "restricted";
