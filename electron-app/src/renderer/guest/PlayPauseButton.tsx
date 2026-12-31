interface PlayPauseButtonProps {
	isPlaying: boolean;
	disabled: boolean;
	onToggle: () => void;
}

const PAUSE_ICON = "M6 4h4v16H6V4zm8 0h4v16h-4V4z";
const PLAY_ICON = "M8 5v14l11-7z";

export function PlayPauseButton({
	isPlaying,
	disabled,
	onToggle,
}: PlayPauseButtonProps) {
	const label = isPlaying ? "Pause" : "Play";
	return (
		<button
			type="button"
			onClick={onToggle}
			disabled={disabled}
			className="play-button"
			data-testid="play-pause-button"
			aria-label={label}
			title={label}
		>
			<svg
				aria-hidden="true"
				className="h-7 w-7"
				fill="currentColor"
				viewBox="0 0 24 24"
			>
				<path d={isPlaying ? PAUSE_ICON : PLAY_ICON} />
			</svg>
		</button>
	);
}
