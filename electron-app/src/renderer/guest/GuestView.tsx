import { useState } from "react";
import { getChannelAppearance } from "../../shared/channel-colours";
import type { ChannelInfo } from "../../shared/listener-messages";
import { ChannelBackdrop } from "../themes/ChannelBackdrop";
import { useThemeMotion } from "../themes/useThemeMotion";
import { ChannelList } from "./ChannelList";
import type { ConnectionStatus } from "./connection/listener-connection";
import type { SubscriptionLoss } from "./connection/subscription-loss";
import { AudioDiagnosticsPanel } from "./diagnostics/AudioDiagnosticsPanel";
import type { DiagnosticTonesControls } from "./diagnostics/useDiagnosticTones";
import { GuestHeader } from "./GuestHeader";
import { GuestHelpModal } from "./help/GuestHelpModal";
import { PlaybackNotice } from "./PlaybackNotice";
import { PlayerDock } from "./PlayerDock";
import { GuestPartyMode } from "./party-mode/GuestPartyMode";
import { usePartyMode } from "./party-mode/usePartyMode";
import type { AudioSyncMetrics } from "./playback/sync-reporter";
import {
	describePlayback,
	isWaitingForInputs,
	playbackNotice,
	statusDotClass,
} from "./playback-status";
import { SubscriptionLossNotice } from "./SubscriptionLossNotice";

export interface GuestViewProps {
	animatedThemes?: boolean;
	status: ConnectionStatus;
	statusText: string;
	channels: ChannelInfo[];
	currentChannelId: string | null;
	subscriptionLoss?: SubscriptionLoss | null;
	isPlaying: boolean;
	sync: AudioSyncMetrics;
	getAnalyser: () => AnalyserNode | null;
	onSelectChannel: (channelId: string) => void;
	onTogglePlay: () => void;
	onResync: () => void;
	diagnostics?: DiagnosticTonesControls;
}

const PLAYER =
	"relative isolate no-drag h-full w-full max-w-md flex-col min-h-0 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),1rem)]";

export function GuestView({
	animatedThemes = false,
	status,
	statusText,
	channels,
	currentChannelId,
	subscriptionLoss = null,
	isPlaying,
	sync,
	getAnalyser,
	onSelectChannel,
	onTogglePlay,
	onResync,
	diagnostics,
}: GuestViewProps) {
	const { motionAllowed } = useThemeMotion();
	const [dialog, setDialog] = useState<"info" | "diagnostics" | null>(null);
	const closeDialog = () => setDialog(null);
	const party = usePartyMode();
	const activeChannel = channels.find(
		(channel) => channel.id === currentChannelId,
	);
	const activeAppearance = activeChannel && getChannelAppearance(activeChannel);

	const playbackContext = { status, statusText, isPlaying, sync };
	const hasNoInputs = isWaitingForInputs(playbackContext, activeChannel);
	const syncStatusText = describePlayback(playbackContext, activeChannel);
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
				<GuestHeader
					onShowInfo={() => setDialog("info")}
					onShowDiagnostics={
						diagnostics ? () => setDialog("diagnostics") : undefined
					}
				/>

				<SubscriptionLossNotice loss={subscriptionLoss} />

				<div className="mt-3 flex-1 min-h-0 overflow-y-auto">
					<ChannelList
						channels={channels}
						currentChannelId={currentChannelId}
						isPlaying={isPlaying}
						animatedThemes={animatedThemes}
						getAnalyser={getAnalyser}
						onSelectChannel={onSelectChannel}
					/>
				</div>

				{isPlaying && !hasNoInputs && (
					<PlaybackNotice notice={playbackNotice(sync)} />
				)}

				<PlayerDock
					channel={activeChannel}
					appearance={activeAppearance}
					artwork={artwork}
					statusText={syncStatusText}
					statusDotClass={statusDotClass(playbackContext)}
					isPlaying={isPlaying}
					canPlay={hasChannels}
					canResync={sync.canResync}
					onTogglePlay={onTogglePlay}
					onShowColour={party.open}
					onResync={onResync}
				/>
			</div>

			<GuestPartyMode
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
			{dialog === "info" && (
				<GuestHelpModal
					onClose={closeDialog}
					status={status}
					connectionQuality={sync.connectionQuality}
					isPlaying={isPlaying}
				/>
			)}
			{dialog === "diagnostics" && diagnostics && (
				<AudioDiagnosticsPanel
					statusText={syncStatusText}
					isPlaying={isPlaying}
					sync={sync}
					diagnostics={diagnostics}
					onClose={closeDialog}
					onResync={onResync}
				/>
			)}
		</div>
	);
}
