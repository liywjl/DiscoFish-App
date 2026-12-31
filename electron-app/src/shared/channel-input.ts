import type { CaptureSource, WindowInfo } from "./recorder-messages";

export type ChannelInput = {
	name: string;
	pid: number;
	streamId: string;
	icon?: string;
	sourceId?: string;
	source?: CaptureSource;
};

export type StartCaptureBody = {
	channelId: string;
	source: CaptureSource;
	sourceId?: string;
	displayName?: string;
};

export function microphoneSourceId(deviceUID: string, channel = 1): string {
	return `microphone:${deviceUID}:${channel}`;
}

export function windowSource({
	windowID,
	title,
	ownerPID,
	ownerAppName,
}: WindowInfo): CaptureSource {
	return { kind: "window", windowID, title, ownerPID, ownerAppName };
}
