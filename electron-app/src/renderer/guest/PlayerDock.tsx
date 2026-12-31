import type { CSSProperties } from "react";
import type { getChannelAppearance } from "../../shared/channel-colours";
import type { ChannelTheme } from "../../shared/channel-themes";
import type { ChannelInfo } from "../../shared/listener-messages";
import { MaterialIcon } from "../ui/MaterialIcon";
import { NowPlayingTile } from "./NowPlayingTile";
import { PlayPauseButton } from "./PlayPauseButton";

interface PlayerDockProps {
	channel: ChannelInfo | undefined;
	appearance: ReturnType<typeof getChannelAppearance> | undefined;
	artwork: ChannelTheme | undefined;
	statusText: string;
	statusDotClass: string;
	isPlaying: boolean;
	canPlay: boolean;
	canResync: boolean;
	onTogglePlay: () => void;
	onShowColour: () => void;
	onResync: () => void;
}

function nowPlayingTitle(channel: ChannelInfo | undefined, canPlay: boolean) {
	if (channel) return channel.name;
	return canPlay ? "Pick a channel" : "Nothing playing";
}

export function PlayerDock({
	channel,
	appearance,
	artwork,
	statusText,
	statusDotClass,
	isPlaying,
	canPlay,
	canResync,
	onTogglePlay,
	onShowColour,
	onResync,
}: PlayerDockProps) {
	const title = nowPlayingTitle(channel, canPlay);
	const colour = appearance?.value;
	const channelColour = colour
		? ({ "--channel": colour } as CSSProperties)
		: undefined;

	return (
		<section
			aria-label="Player"
			className="player-dock"
			style={channelColour}
			data-testid="player-dock"
		>
			<div className="flex items-center gap-3">
				<NowPlayingTile colour={colour} theme={artwork} />
				<div className="min-w-0 flex-1">
					<p
						className="line-clamp-2 font-display text-base font-semibold leading-snug text-on-surface [overflow-wrap:anywhere]"
						title={title}
						data-testid="now-playing-title"
					>
						{title}
					</p>
					<p className="mt-0.5 flex min-h-5 items-start gap-2 font-sans text-sm leading-5 text-on-surface-variant">
						<span
							className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
							data-testid="status-indicator"
						/>
						<span data-testid="status-text">{statusText}</span>
					</p>
				</div>
				<PlayPauseButton
					isPlaying={isPlaying}
					disabled={!canPlay}
					onToggle={onTogglePlay}
				/>
			</div>

			<div className="mt-3 grid grid-cols-2 gap-2">
				<button
					type="button"
					onClick={onShowColour}
					disabled={!channel}
					className="dock-action"
					data-testid="show-channel-colour"
				>
					<MaterialIcon name="fullscreen" />
					Show my colour
				</button>
				<button
					type="button"
					onClick={onResync}
					disabled={!canResync}
					className="dock-action"
					data-testid="resync-button"
				>
					<MaterialIcon name="sync" />
					Resync audio
				</button>
			</div>
		</section>
	);
}
