import type { ChannelInput } from "../../shared/channel-input";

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
