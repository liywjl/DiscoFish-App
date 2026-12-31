import type { ChannelInput } from "../../../shared/channel-input";
import { MaterialIcon } from "../../ui/MaterialIcon";
import { ToggleChip } from "../../ui/ToggleChip";
import { InputAvatar } from "../inputs/InputAvatar";

interface PendingRemovalOptionProps {
	input: ChannelInput;
	pending: boolean;
	onToggle: (streamId: string) => void;
}

const OPTION =
	"group relative flex items-center gap-2 rounded-xl border p-2 text-left transition-all border-outline/20 bg-surface-container-low hover:border-outline/40 hover:bg-surface-container-high aria-pressed:border-error/40 aria-pressed:bg-error/10 aria-pressed:opacity-60";
const AVATAR =
	"h-7 w-7 shrink-0 rounded-lg flex items-center justify-center overflow-hidden bg-surface-container-high group-aria-pressed:bg-error/20 group-aria-pressed:ring-1 group-aria-pressed:ring-error";
const NAME =
	"text-xs font-medium truncate text-on-surface group-aria-pressed:text-error/70 group-aria-pressed:line-through";

export function PendingRemovalOption({
	input,
	pending,
	onToggle,
}: PendingRemovalOptionProps) {
	return (
		<ToggleChip
			pressed={pending}
			onClick={() => onToggle(input.streamId)}
			className={OPTION}
			data-testid="overflow-input-option"
		>
			<InputAvatar
				name={input.name}
				icon={input.icon}
				className={AVATAR}
				imageClassName="h-5 w-5 object-contain"
				fallback={
					<MaterialIcon
						name="mic"
						className="text-sm text-on-surface-variant group-aria-pressed:text-error/70"
					/>
				}
			/>
			<div className="min-w-0 flex-1">
				<div className={NAME}>{input.name}</div>
			</div>
			{pending && (
				<div className="absolute top-1 right-1">
					<div className="h-3.5 w-3.5 rounded-full bg-error flex items-center justify-center text-white">
						<svg
							aria-hidden="true"
							xmlns="http://www.w3.org/2000/svg"
							width="8"
							height="8"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="4"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<polyline points="20 6 9 17 4 12"></polyline>
						</svg>
					</div>
				</div>
			)}
		</ToggleChip>
	);
}
