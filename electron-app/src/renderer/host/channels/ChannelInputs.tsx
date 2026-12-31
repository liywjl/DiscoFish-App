import type { ChannelInput } from "../../../shared/channel-input";
import { InputAvatar } from "../inputs/InputAvatar";
import { RemoveInputBadge } from "../inputs/RemoveInputBadge";

interface ChannelInputsProps {
	inputs: ChannelInput[];
	onSelectInputs: () => void;
	onShowAllInputs: () => void;
	onRemoveInput: (sourceId: string) => void;
}

const MAX_VISIBLE_INPUTS = 2;
const ADD_INPUT_BUTTON =
	"flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-outline-variant/25 bg-surface-lowest/70 px-3 text-xs font-medium text-on-surface-variant transition-colors hover:border-secondary/40 hover:bg-surface-high hover:text-on-surface";
const INPUT_AVATAR =
	"flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-outline-variant/20 bg-surface-lowest";
const OVERFLOW_BUTTON =
	"flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant/20 bg-surface-lowest text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-high";

export function ChannelInputs({
	inputs,
	onSelectInputs,
	onShowAllInputs,
	onRemoveInput,
}: ChannelInputsProps) {
	const visibleInputs = inputs.slice(0, MAX_VISIBLE_INPUTS);
	const overflowCount = inputs.length - visibleInputs.length;

	return (
		<div
			className="channel-host-inputs flex min-w-0 flex-wrap items-center gap-1.5"
			data-testid="channel-inputs-section"
		>
			<button
				type="button"
				className={ADD_INPUT_BUTTON}
				onClick={onSelectInputs}
				data-testid="select-inputs-button"
				data-tooltip-id="channel-tooltip"
				data-tooltip-content="Add or remove inputs"
			>
				<svg
					aria-hidden="true"
					xmlns="http://www.w3.org/2000/svg"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					<line x1="12" y1="5" x2="12" y2="19" />
					<line x1="5" y1="12" x2="19" y2="12" />
				</svg>
				Add input
			</button>

			{inputs.length === 0 && (
				<span className="text-xs text-on-surface-variant">
					No input selected
				</span>
			)}

			{visibleInputs.map((input) => (
				<div
					key={input.streamId}
					className="group/input relative shrink-0 cursor-default"
					data-tooltip-id="channel-tooltip"
					data-tooltip-content={input.name}
				>
					<InputAvatar
						name={input.name}
						icon={input.icon}
						className={INPUT_AVATAR}
					/>
					<RemoveInputBadge
						name={input.name}
						onRemove={() => onRemoveInput(input.streamId)}
						revealClassName="group-hover/input:opacity-100"
						testId="remove-input-button"
					/>
				</div>
			))}

			{overflowCount > 0 && (
				<button
					type="button"
					className={OVERFLOW_BUTTON}
					onClick={onShowAllInputs}
					data-testid="overflow-button"
				>
					+{overflowCount}
				</button>
			)}
		</div>
	);
}
