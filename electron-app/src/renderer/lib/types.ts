import type { ChannelInput } from "../../shared/channel-input";

export type { ChannelInput } from "../../shared/channel-input";

export type Channel = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputs: ChannelInput[];
	listeners: number;
};

export type InputOption = {
	id: string;
	name: string;
	detail?: string;
	icon?: string;
	isWindow?: boolean;
	windowID?: number;
	ownerPID?: number;
	ownerAppName?: string;
};

export type WindowInfo = {
	windowID: number;
	title: string;
	ownerPID: number;
	ownerAppName: string;
	bundleId?: string;
	icon?: string; // base64 encoded PNG
};

export type PerfPayload = {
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
	listeners: {
		total: number;
		streams: Array<{
			id: string;
			appName: string;
			appPid: number;
			clientCount: number;
		}>;
	};
	users: {
		count: number;
		clients: Array<{
			id: string;
			ip?: string;
			streamId?: string;
			channelId?: string;
			connectedAt: number;
			lastRttMs?: number;
			lastPongAt?: number;
		}>;
	};
	eventLoop: { lagMs: number };
	audioQuality: {
		framesEncoded: number;
		framesDropped: number;
		softBackpressureDrops?: number;
		hardBackpressureDisconnects?: number;
		encodeErrors: number;
		inputSamplesClipped?: number;
		inputSamplesInvalid?: number;
		averageEncodeTimeMs: number;
		maxEncodeTimeMs: number;
	};
	helperConnected: boolean;
};

export type AppMetaPayload = {
	version: string;
	lastUpdateCheckAt: number | null;
};
