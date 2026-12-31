import type {
	ClockSyncRequestMessage,
	ClockSyncResponseMessage,
	TimelineAudioCodec,
} from "./timeline-protocol";

export type StreamInfo = {
	id: string;
	appName: string;
	appPid: number;
	clientCount: number;
};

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

type StreamsMessage = {
	type: "streams";
	streams: StreamInfo[];
	channels: ChannelInfo[];
	config?: { sampleRate: number; channels: number };
};

export type SubscribedMessage = {
	type: "subscribed";
	streamId?: string;
	channelId?: string;
	appName?: string;
	channelName?: string;
	codec?: TimelineAudioCodec;
};

type StreamEndedMessage = {
	type: "stream_ended";
	streamId: string;
};

export type ServerErrorMessage = {
	type: "server_error";
	code: string;
	message: string;
	channelId?: string;
	streamId?: string;
};

export type ControlMessage =
	| ListenerSettingsMessage
	| StreamsMessage
	| SubscribedMessage
	| StreamEndedMessage
	| ServerErrorMessage
	| ClockSyncRequestMessage
	| ClockSyncResponseMessage;

export function encodeControlMessage(message: ControlMessage): string {
	return JSON.stringify(message);
}
