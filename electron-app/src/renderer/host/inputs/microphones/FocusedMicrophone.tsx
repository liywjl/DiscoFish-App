import type { FocusedMicrophoneProps } from "./types";

export function FocusedMicrophone({
	option,
	description,
	resumable,
	busy,
	onResume,
	onToggle,
}: FocusedMicrophoneProps) {
	return (
		<>
			<h3 className="break-words text-sm font-semibold text-on-surface">
				{option.name}
			</h3>
			<p className="mt-2 text-xs text-on-surface-variant">{description}</p>
			<div className="mt-4 rounded-lg border border-outline/20 bg-surface-low p-3">
				<p className="text-sm text-on-surface">Mono input</p>
				<p className="mt-1 text-xs text-on-surface-variant">
					Plays through both left and right speakers.
				</p>
			</div>
			{resumable && (
				<button
					type="button"
					disabled={busy}
					className="btn-primary mt-4 w-full text-sm disabled:opacity-40"
					onClick={() => onResume(option)}
				>
					Resume microphone
				</button>
			)}
			{option.selected && (
				<button
					type="button"
					disabled={busy}
					className="btn-secondary mt-3 w-full text-sm"
					onClick={() => onToggle(option)}
				>
					Remove from channel
				</button>
			)}
		</>
	);
}
