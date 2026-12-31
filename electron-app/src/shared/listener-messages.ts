import type {
	ClockSyncRequestMessage,
	ClockSyncResponseMessage,
	TimelineAudioCodec,
} from "./timeline-protocol";

export type ChannelInfo = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputs: string[];
	streamIds: string[];
	listenerCount: number;
};

type ListenerSettingsMessage = {
	type: "listener_settings";
	animatedThemes: boolean;
};

type ChannelsMessage = {
	type: "channels";
	channels: ChannelInfo[];
	config?: { sampleRate: number; channels: number };
};

type SubscribedMessage = {
	type: "subscribed";
	channelId: string;
	channelName: string;
	codec?: TimelineAudioCodec;
};

type DebugToneStartedMessage = {
	type: "debug_tone_started";
	label: string;
};

type DebugToneEndedMessage = {
	type: "debug_tone_ended";
};

export type ServerErrorMessage = {
	type: "server_error";
	code: string;
	message: string;
	channelId?: string;
};

export type ControlMessage =
	| ListenerSettingsMessage
	| ChannelsMessage
	| SubscribedMessage
	| DebugToneStartedMessage
	| DebugToneEndedMessage
	| ServerErrorMessage
	| ClockSyncRequestMessage
	| ClockSyncResponseMessage;

export function encodeControlMessage(message: ControlMessage): string {
	return JSON.stringify(message);
}
