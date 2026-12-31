import { useEffect, useRef, useState } from "react";
import { getChannelAppearance } from "../../shared/channel-colours";
import type { ChannelInfo, StreamInfo } from "../../shared/listener-messages";
import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "../hooks/useAudioPlayer";
import type { DiagnosticTonesControls } from "../hooks/useDiagnosticTones";
import { usePartyMode } from "../hooks/usePartyMode";
import { useThemeMotion } from "../hooks/useThemeMotion";
import type { Status } from "../hooks/useWebSocketStream";
import {
	describeSyncStatus,
	isWaitingForInputs,
	NO_INPUTS_STATUS,
	playbackNotice,
	statusDotClass,
} from "../lib/listen-status";
import type { SubscriptionLoss } from "../lib/subscription-loss";
import { AudioDiagnosticsPanel } from "./AudioDiagnosticsPanel";
import { ChannelPartyMode } from "./ChannelPartyMode";
import { ChannelBackdrop } from "./channel-theme/ChannelBackdrop";
import { InfoModal } from "./InfoModal";
import { ListenHeader } from "./listen-view/ListenHeader";
import { ListenOptions } from "./listen-view/ListenOptions";
import { NowPlayingTile } from "./listen-view/NowPlayingTile";
import { PlaybackNotice } from "./listen-view/PlaybackNotice";
import { PlayerDock } from "./listen-view/PlayerDock";
import { SubscriptionLossNotice } from "./listen-view/SubscriptionLossNotice";

export interface ListenViewProps {
	animatedThemes?: boolean;
	status: Status;
	statusText: string;
	streams: StreamInfo[];
	channels: ChannelInfo[];
	currentStreamId: string | null;
	currentChannelId: string | null;
	subscriptionLoss?: SubscriptionLoss | null;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
	getAnalyser: () => AnalyserNode | null;
	onSelectStream: (streamId: string) => void;
	onSelectChannel: (channelId: string) => void;
	onTogglePlay: () => void;
	onResync: () => void;
	diagnostics?: DiagnosticTonesControls;
	onRefresh?: () => void;
}

type ListenDialog = "info" | "diagnostics";

const PLAYER =
	"relative isolate no-drag h-full w-full max-w-md flex-col min-h-0 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1rem)]";

function nowPlayingTitle(
	channel: ChannelInfo | undefined,
	stream: StreamInfo | undefined,
	hasContent: boolean,
) {
	if (channel) return channel.name;
	if (stream) return stream.appName;
	return hasContent ? "Pick a channel" : "Nothing playing";
}

// A restarted host lists no channels for a moment, and the display has to
// survive that: a phone in fullscreen can't reopen it without a tap.
function useChannelThroughReconnect(
	activeChannel: ListenViewProps["channels"][number] | undefined,
	status: ListenViewProps["status"],
) {
	const lastActiveChannel = useRef(activeChannel);
	if (activeChannel) lastActiveChannel.current = activeChannel;
	const isReconnecting = status === "connecting";
	return (
		activeChannel ?? (isReconnecting ? lastActiveChannel.current : undefined)
	);
}

export function ListenView({
	animatedThemes = false,
	status,
	statusText,
	streams,
	channels,
	currentStreamId,
	currentChannelId,
	subscriptionLoss = null,
	isPlaying,
	quality,
	sync,
	getAnalyser,
	onSelectStream,
	onSelectChannel,
	onTogglePlay,
	onResync,
	diagnostics,
	onRefresh = () => window.location.reload(),
}: ListenViewProps) {
	const { motionAllowed } = useThemeMotion();
	const [dialog, setDialog] = useState<ListenDialog | null>(null);
	const closeDialog = () => setDialog(null);
	const party = usePartyMode();
	const activeChannel = channels.find(
		(channel) => channel.id === currentChannelId,
	);
	const activeStream = streams.find((stream) => stream.id === currentStreamId);
	const activeAppearance = activeChannel
		? getChannelAppearance(activeChannel, channels.indexOf(activeChannel))
		: undefined;
	const { isOpen: partyOpen, close: closeParty } = party;
	const partyChannel = useChannelThroughReconnect(activeChannel, status);

	useEffect(() => {
		if (partyOpen && !partyChannel) closeParty();
	}, [partyOpen, partyChannel, closeParty]);

	const listenState = { status, statusText, isPlaying, sync };
	const hasNoInputs = isWaitingForInputs(listenState, activeChannel);
	const syncStatusText = hasNoInputs
		? NO_INPUTS_STATUS
		: describeSyncStatus(listenState);
	const hasContent = channels.length > 0 || streams.length > 0;
	const showBackdrop = animatedThemes && activeChannel && !partyOpen;

	return (
		<div
			ref={party.containerRef}
			className="h-dvh flex justify-center bg-surface drag overflow-hidden"
		>
			<div
				className={`${partyOpen ? "hidden" : "flex"} ${PLAYER}`}
				data-testid="listen-player"
			>
				{showBackdrop && activeAppearance && (
					<ChannelBackdrop
						theme={activeAppearance.theme}
						listenerCount={activeChannel.listenerCount}
						isPlaying={isPlaying && motionAllowed}
					/>
				)}
				<ListenHeader
					onRefresh={onRefresh}
					onShowInfo={() => setDialog("info")}
					onShowDiagnostics={
						diagnostics ? () => setDialog("diagnostics") : undefined
					}
				/>

				<SubscriptionLossNotice loss={subscriptionLoss} />

				<div className="mt-3 flex-1 min-h-0 overflow-y-auto">
					<ListenOptions
						channels={channels}
						streams={streams}
						currentChannelId={currentChannelId}
						currentStreamId={currentStreamId}
						isPlaying={isPlaying}
						animatedThemes={animatedThemes}
						getAnalyser={getAnalyser}
						onSelectChannel={onSelectChannel}
						onSelectStream={onSelectStream}
					/>
				</div>

				{isPlaying && !hasNoInputs && (
					<PlaybackNotice notice={playbackNotice(sync, quality)} />
				)}

				<PlayerDock
					title={nowPlayingTitle(activeChannel, activeStream, hasContent)}
					tile={
						<NowPlayingTile
							colour={activeAppearance?.value}
							theme={animatedThemes ? activeAppearance?.theme : undefined}
						/>
					}
					colour={activeAppearance?.value}
					statusText={syncStatusText}
					statusDotClass={statusDotClass(listenState)}
					isPlaying={isPlaying}
					canPlay={hasContent}
					canShowColour={activeChannel !== undefined}
					canResync={sync.canResync}
					onTogglePlay={onTogglePlay}
					onShowColour={party.open}
					onResync={onResync}
				/>
			</div>

			{partyOpen && partyChannel && (
				<ChannelPartyMode
					animatedThemes={animatedThemes}
					channel={partyChannel}
					channels={activeChannel ? channels : [partyChannel]}
					statusText={status === "connecting" ? statusText : syncStatusText}
					isPlaying={isPlaying}
					canResync={sync.canResync}
					onTogglePlay={onTogglePlay}
					onResync={onResync}
					onClose={closeParty}
				/>
			)}

			{dialog === "info" && (
				<InfoModal
					onClose={closeDialog}
					status={status}
					quality={quality}
					isPlaying={isPlaying}
				/>
			)}
			{dialog === "diagnostics" && diagnostics && (
				<AudioDiagnosticsPanel
					statusText={syncStatusText}
					isPlaying={isPlaying}
					quality={quality}
					sync={sync}
					diagnostics={diagnostics}
					onClose={closeDialog}
					onResync={onResync}
				/>
			)}
		</div>
	);
}
