import type { CSSProperties, ReactNode } from "react";
import { MaterialIcon } from "../MaterialIcon";
import { PlayPauseButton } from "./PlayPauseButton";

interface PlayerDockProps {
	title: string;
	tile: ReactNode;
	colour?: string;
	statusText: string;
	statusDotClass: string;
	isPlaying: boolean;
	canPlay: boolean;
	canShowColour: boolean;
	canResync: boolean;
	onTogglePlay: () => void;
	onShowColour: () => void;
	onResync: () => void;
}

export function PlayerDock({
	title,
	tile,
	colour,
	statusText,
	statusDotClass,
	isPlaying,
	canPlay,
	canShowColour,
	canResync,
	onTogglePlay,
	onShowColour,
	onResync,
}: PlayerDockProps) {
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
				{tile}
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
					disabled={!canShowColour}
					className="dock-action"
					data-testid="show-channel-colour"
				>
					<MaterialIcon name="fullscreen" className="text-xl" />
					Show my colour
				</button>
				<button
					type="button"
					onClick={onResync}
					disabled={!canResync}
					className="dock-action"
					data-testid="resync-button"
				>
					<MaterialIcon name="sync" className="text-xl" />
					Resync audio
				</button>
			</div>
		</section>
	);
}
