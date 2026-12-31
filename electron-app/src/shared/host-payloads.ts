import type { ChannelInput } from "./channel-input";
import type { StreamInfo } from "./listener-messages";

export type WindowInfo = {
	windowID: number;
	title: string;
	ownerPID: number;
	ownerAppName: string;
	bundleId?: string;
	icon?: string;
};

export type HostInfo = {
	ip: string;
	apiPort: number;
	devUiPort: number;
	prodUiPort: number;
};

export type P2PHostStatus = {
	enabled: boolean;
	pairingCode: string | null;
	connectedPeers: number;
};

export type P2PStatus = {
	supported: boolean;
	host?: P2PHostStatus;
};

export type HostChannel = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	listenerCount: number;
	inputs: string[];
	streamIds: string[];
	inputDetails: ChannelInput[];
};

export type ChannelSnapshot = {
	listenerCount: number;
	channels: HostChannel[];
};

export type AppMeta = {
	version: string;
	lastUpdateCheckAt: number | null;
};

export type ListenerConnection = {
	id: string;
	ip?: string;
	streamId?: string;
	channelId?: string;
	connectedAt: number;
	lastRttMs?: number;
	lastPongAt?: number;
};

export type SystemSnapshot = {
	now: number;
	uptimeSec: number;
	cpu: {
		percent: number;
		cores: number;
		load1: number;
		load5: number;
		load15: number;
	};
	memory: { total: number; free: number; processRss: number };
	network: { audioBytesPerSec: number; audioBytesTotal: number };
	eventLoop: { lagMs: number };
	audioQuality: {
		framesEncoded: number;
		framesDropped: number;
		softBackpressureDrops: number;
		hardBackpressureDisconnects: number;
		encodeErrors: number;
		inputSamplesClipped: number;
		inputSamplesInvalid: number;
		averageEncodeTimeMs: number;
		maxEncodeTimeMs: number;
	};
};

export type PerfPayload = SystemSnapshot & {
	listeners: { total: number; streams: StreamInfo[] };
	users: { count: number; clients: ListenerConnection[] };
	resources: Record<string, number>;
	helperConnected: boolean;
};
