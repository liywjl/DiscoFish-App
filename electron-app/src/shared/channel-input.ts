import type { CapturableApp, CaptureSource } from "./recorder-messages";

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

export function appStreamId(app: Pick<CapturableApp, "id">): string {
	return `app_${app.id}`;
}

export function appSource({
	id,
	title,
	appPid,
	appName,
}: CapturableApp): CaptureSource {
	return { kind: "app", id, title, appPid, appName };
}
