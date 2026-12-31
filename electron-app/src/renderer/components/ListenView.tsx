import { useState } from "react";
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
	describePlayback,
	isWaitingForInputs,
	playbackNotice,
	statusDotClass,
} from "../lib/listen-status";
import type { SubscriptionLoss } from "../lib/subscription-loss";
import { ChannelBackdrop } from "./channel-theme/ChannelBackdrop";
import { type ListenDialog, ListenDialogs } from "./listen-view/ListenDialogs";
import { ListenHeader } from "./listen-view/ListenHeader";
import { ListenOptions } from "./listen-view/ListenOptions";
import { ListenParty } from "./listen-view/ListenParty";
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

function channelAppearance(channel: ChannelInfo, channels: ChannelInfo[]) {
	return getChannelAppearance(channel, channels.indexOf(channel));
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
	const activeAppearance =
		activeChannel && channelAppearance(activeChannel, channels);

	const listenState = { status, statusText, isPlaying, sync };
	const hasNoInputs = isWaitingForInputs(listenState, activeChannel);
	const syncStatusText = describePlayback(listenState, activeChannel);
	const hasContent = channels.length > 0 || streams.length > 0;
	const artwork = animatedThemes ? activeAppearance?.theme : undefined;

	return (
		<div
			ref={party.containerRef}
			className="h-dvh flex justify-center bg-surface drag overflow-hidden"
		>
			<div
				className={`${party.isOpen ? "hidden" : "flex"} ${PLAYER}`}
				data-testid="listen-player"
			>
				{artwork && activeChannel && !party.isOpen && (
					<ChannelBackdrop
						theme={artwork}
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
						<NowPlayingTile colour={activeAppearance?.value} theme={artwork} />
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

			<ListenParty
				isOpen={party.isOpen}
				animatedThemes={animatedThemes}
				activeChannel={activeChannel}
				channels={channels}
				status={status}
				connectionText={statusText}
				playbackText={syncStatusText}
				isPlaying={isPlaying}
				canResync={sync.canResync}
				onTogglePlay={onTogglePlay}
				onResync={onResync}
				onClose={party.close}
			/>
			<ListenDialogs
				dialog={dialog}
				status={status}
				statusText={syncStatusText}
				isPlaying={isPlaying}
				quality={quality}
				sync={sync}
				diagnostics={diagnostics}
				onClose={closeDialog}
				onResync={onResync}
			/>
		</div>
	);
}
