export type WindowInfo = {
	windowID: number;
	title: string;
	ownerPID: number;
	ownerAppName: string;
	bundleId?: string;
	icon?: string;
};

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
	inputs: string[]; // app names
	streamIds: string[]; // active stream IDs for this channel
	listenerCount: number;
};

export type StreamsMessage = {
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
	/** Negotiated audio codec for this subscription ("pcm" when absent). */
	codec?: "pcm" | "opus";
};
