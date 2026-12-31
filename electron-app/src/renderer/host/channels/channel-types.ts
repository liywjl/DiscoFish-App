import type { ChannelInput } from "../../../shared/channel-input";

export type Channel = {
	id: string;
	name: string;
	theme: string;
	inputs: ChannelInput[];
	listeners: number;
};

export type AppOption = {
	id: string;
	name: string;
	detail?: string;
	icon?: string;
};
