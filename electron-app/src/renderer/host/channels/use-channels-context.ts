import { createContext, useContext } from "react";
import type { AudioInputDevice } from "../../../shared/recorder-messages";
import type { AppOption, Channel } from "./channel-types";

export interface ChannelsState {
	channels: Channel[];
	listenerCount?: number;
	appOptions: AppOption[];
	isLoadingApps: boolean;
}

export interface ChannelActions {
	addMicrophone: (
		channelId: string,
		device: AudioInputDevice,
		inputChannel?: number,
	) => Promise<void>;
	setInputDevice: (
		channelId: string,
		appId: string,
		device: AudioInputDevice | null,
		firstChannel: number,
	) => Promise<void>;
	addChannel: () => void;
	ensureChannel: () => void;
	removeChannel: (id: string) => Promise<void>;
	renameChannel: (id: string, name: string) => void;
	setChannelTheme: (id: string, themeId: string) => void;
	addInput: (channelId: string, appId: string) => Promise<void>;
	refreshApps: () => void;
	removeInput: (channelId: string, sourceId: string) => Promise<void>;
}

export const ChannelsStateContext = createContext<ChannelsState | null>(null);
export const ChannelActionsContext = createContext<ChannelActions | null>(null);

function required<T>(value: T | null, hook: string): T {
	if (!value) throw new Error(`${hook} must be used inside ChannelsProvider`);
	return value;
}

export function useChannelsState() {
	return required(useContext(ChannelsStateContext), "useChannelsState");
}

export function useChannelActions() {
	return required(useContext(ChannelActionsContext), "useChannelActions");
}
