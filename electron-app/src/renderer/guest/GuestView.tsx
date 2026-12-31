import { useState } from "react";
import { getChannelAppearance } from "../../shared/channel-colours";
import type { ChannelInfo } from "../../shared/listener-messages";
import { ChannelBackdrop } from "../themes/ChannelBackdrop";
import { useThemeMotion } from "../themes/useThemeMotion";
import type { ConnectionStatus } from "./connection/listener-connection";
import type { SubscriptionLoss } from "./connection/subscription-loss";
import type { DiagnosticTonesControls } from "./diagnostics/useDiagnosticTones";
import { type ListenDialog, ListenDialogs } from "./ListenDialogs";
import { ListenHeader } from "./ListenHeader";
import { ListenOptions } from "./ListenOptions";
import { ListenParty } from "./ListenParty";
import {
	describePlayback,
	isWaitingForInputs,
	playbackNotice,
	statusDotClass,
} from "./listen-status";
import { NowPlayingTile } from "./NowPlayingTile";
import { PlaybackNotice } from "./PlaybackNotice";
import { PlayerDock } from "./PlayerDock";
import { usePartyMode } from "./party-mode/usePartyMode";
import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "./playback/useAudioPlayer";
import { SubscriptionLossNotice } from "./SubscriptionLossNotice";

export interface GuestViewProps {
	animatedThemes?: boolean;
	status: ConnectionStatus;
	statusText: string;
	channels: ChannelInfo[];
	currentChannelId: string | null;
	subscriptionLoss?: SubscriptionLoss | null;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
	getAnalyser: () => AnalyserNode | null;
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
	hasChannels: boolean,
) {
	if (channel) return channel.name;
	return hasChannels ? "Pick a channel" : "Nothing playing";
}

function channelAppearance(channel: ChannelInfo, channels: ChannelInfo[]) {
	return getChannelAppearance(channel, channels.indexOf(channel));
}

export function GuestView({
	animatedThemes = false,
	status,
	statusText,
	channels,
	currentChannelId,
	subscriptionLoss = null,
	isPlaying,
	quality,
	sync,
	getAnalyser,
	onSelectChannel,
	onTogglePlay,
	onResync,
	diagnostics,
	onRefresh = () => window.location.reload(),
}: GuestViewProps) {
	const { motionAllowed } = useThemeMotion();
	const [dialog, setDialog] = useState<ListenDialog | null>(null);
	const closeDialog = () => setDialog(null);
	const party = usePartyMode();
	const activeChannel = channels.find(
		(channel) => channel.id === currentChannelId,
	);
	const activeAppearance =
		activeChannel && channelAppearance(activeChannel, channels);

	const listenState = { status, statusText, isPlaying, sync };
	const hasNoInputs = isWaitingForInputs(listenState, activeChannel);
	const syncStatusText = describePlayback(listenState, activeChannel);
	const hasChannels = channels.length > 0;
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
						currentChannelId={currentChannelId}
						isPlaying={isPlaying}
						animatedThemes={animatedThemes}
						getAnalyser={getAnalyser}
						onSelectChannel={onSelectChannel}
					/>
				</div>

				{isPlaying && !hasNoInputs && (
					<PlaybackNotice notice={playbackNotice(sync, quality)} />
				)}

				<PlayerDock
					title={nowPlayingTitle(activeChannel, hasChannels)}
					tile={
						<NowPlayingTile colour={activeAppearance?.value} theme={artwork} />
					}
					colour={activeAppearance?.value}
					statusText={syncStatusText}
					statusDotClass={statusDotClass(listenState)}
					isPlaying={isPlaying}
					canPlay={hasChannels}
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
