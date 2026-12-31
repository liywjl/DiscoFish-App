import type { ReactNode } from "react";
import type { ChannelInfo } from "../../../shared/listener-messages";

export interface PartyViewProps {
	channel: ChannelInfo;
	channels: ChannelInfo[];
	statusText: string;
	isPlaying: boolean;
	canResync: boolean;
	onTogglePlay: () => void;
	onResync: () => void;
	onClose: () => void;
}

export type PartyDisplayProps = Omit<PartyViewProps, "channels"> & {
	themeName: string;
	background: string;
	foreground: string;
	tools?: ReactNode;
	artwork?: ReactNode;
};
