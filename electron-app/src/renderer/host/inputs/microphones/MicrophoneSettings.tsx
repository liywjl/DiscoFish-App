import { MaterialIcon } from "../../../ui/MaterialIcon";
import type { MicrophoneOption } from "../microphone-options";

interface MicrophoneSettingsProps {
	option?: MicrophoneOption;
	description: string;
	resumable: boolean;
	busy: boolean;
	onResume: (option: MicrophoneOption) => void;
	onToggle: (option: MicrophoneOption) => void;
}

export function MicrophoneSettings({
	option,
	description,
	resumable,
	busy,
	onResume,
	onToggle,
}: MicrophoneSettingsProps) {
	return (
		<aside
			className="min-w-0 border-t border-outline/20 bg-surface-high p-4 sm:overflow-y-auto sm:border-l sm:border-t-0"
			aria-label="Microphone settings"
		>
			<div className="mb-4 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
				Audio settings
			</div>
			{!option && (
				<div className="py-5 text-center text-on-surface-variant">
					<MaterialIcon name="mic" className="mb-2" />
					<p className="text-sm">Select a microphone to add your voice.</p>
				</div>
			)}
			{option && (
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
			)}
		</aside>
	);
}
