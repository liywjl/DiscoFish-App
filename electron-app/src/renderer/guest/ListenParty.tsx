import { useEffect, useRef } from "react";
import type { ChannelInfo } from "../../shared/listener-messages";
import type { ConnectionStatus } from "./connection/listener-connection";
import { ChannelPartyMode } from "./party-mode/ChannelPartyMode";

interface ListenPartyProps {
	isOpen: boolean;
	animatedThemes: boolean;
	activeChannel: ChannelInfo | undefined;
	channels: ChannelInfo[];
	status: ConnectionStatus;
	connectionText: string;
	playbackText: string;
	isPlaying: boolean;
	canResync: boolean;
	onTogglePlay: () => void;
	onResync: () => void;
	onClose: () => void;
}

// A restarted host lists no channels for a moment, and the display has to
// survive that: a phone in fullscreen can't reopen it without a tap.
function useChannelThroughReconnect(
	activeChannel: ChannelInfo | undefined,
	isReconnecting: boolean,
) {
	const lastActiveChannel = useRef(activeChannel);
	if (activeChannel) lastActiveChannel.current = activeChannel;
	return (
		activeChannel ?? (isReconnecting ? lastActiveChannel.current : undefined)
	);
}

export function ListenParty({
	isOpen,
	animatedThemes,
	activeChannel,
	channels,
	status,
	connectionText,
	playbackText,
	isPlaying,
	canResync,
	onTogglePlay,
	onResync,
	onClose,
}: ListenPartyProps) {
	const isReconnecting = status === "connecting";
	const channel = useChannelThroughReconnect(activeChannel, isReconnecting);

	useEffect(() => {
		if (isOpen && !channel) onClose();
	}, [isOpen, channel, onClose]);

	if (!isOpen || !channel) return null;
	return (
		<ChannelPartyMode
			animatedThemes={animatedThemes}
			channel={channel}
			channels={activeChannel ? channels : [channel]}
			statusText={isReconnecting ? connectionText : playbackText}
			isPlaying={isPlaying}
			canResync={canResync}
			onTogglePlay={onTogglePlay}
			onResync={onResync}
			onClose={onClose}
		/>
	);
}
