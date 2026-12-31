import { MaterialIcon } from "../../../ui/MaterialIcon";
import type { MicrophoneOption } from "../microphone-options";
import { SourceCard } from "../SourceCard";

interface MicrophoneCardProps {
	option: MicrophoneOption;
	description: string;
	focused: boolean;
	busy: boolean;
	onToggle: (option: MicrophoneOption) => void;
	onFocus: (id: string) => void;
}

const MICROPHONE_BUTTON =
	"flex w-full min-w-0 flex-col gap-2 rounded-xl p-3 text-left transition-colors hover:bg-surface-container-high disabled:opacity-60";

export function MicrophoneCard({
	option,
	description,
	focused,
	busy,
	onToggle,
	onFocus,
}: MicrophoneCardProps) {
	const unavailable = !option.device && !option.selected;
	return (
		<SourceCard
			selected={Boolean(option.selected)}
			focused={focused}
			settingsButton={
				<button
					type="button"
					aria-label={`Audio settings for ${option.name}`}
					onClick={() => onFocus(option.id)}
					className="absolute bottom-1 right-1 rounded-md p-2 text-primary hover:bg-primary/10"
				>
					<MaterialIcon name="tune" />
				</button>
			}
		>
			<button
				type="button"
				aria-pressed={!!option.selected}
				aria-label={option.name}
				title={option.name}
				disabled={busy || unavailable}
				onClick={() => onToggle(option)}
				className={MICROPHONE_BUTTON}
				data-testid="microphone-option"
			>
				<span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-container-high">
					<MaterialIcon name="mic" className="text-on-surface-variant" />
				</span>
				<span className="w-full truncate text-xs font-medium text-on-surface">
					{option.name}
				</span>
				<span className="w-full truncate pr-6 text-[10px] text-on-surface-variant">
					{description}
				</span>
			</button>
		</SourceCard>
	);
}
