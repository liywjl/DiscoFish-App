import type { MicrophoneOption } from "../../lib/microphone-options";
import {
	FOCUSED_SOURCE,
	SELECTED_SOURCE,
	SOURCE_CARD,
	UNSELECTED_SOURCE,
} from "../input-selection/source-card-classes";
import { MaterialIcon } from "../MaterialIcon";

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
		<div
			className={`${SOURCE_CARD} ${option.selected ? SELECTED_SOURCE : UNSELECTED_SOURCE} ${focused ? FOCUSED_SOURCE : ""}`}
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
					<MaterialIcon
						name="mic"
						className="text-lg text-on-surface-variant"
					/>
				</span>
				<span className="w-full truncate text-xs font-medium text-on-surface">
					{option.name}
				</span>
				<span className="w-full truncate pr-6 text-[10px] text-on-surface-variant">
					{description}
				</span>
			</button>
			{option.selected && (
				<>
					<span className="pointer-events-none absolute right-2 top-2 text-primary">
						<MaterialIcon name="check_circle" className="text-sm" />
					</span>
					<button
						type="button"
						aria-label={`Audio settings for ${option.name}`}
						onClick={() => onFocus(option.id)}
						className="absolute bottom-1 right-1 rounded-md p-2 text-primary hover:bg-primary/10"
					>
						<MaterialIcon name="tune" className="text-sm" />
					</button>
				</>
			)}
		</div>
	);
}
