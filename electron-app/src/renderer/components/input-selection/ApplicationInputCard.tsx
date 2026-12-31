import type { ChannelInput } from "../../../shared/channel-input";
import { deviceSourceOf } from "../../lib/device-capture";
import type { InputOption } from "../../lib/types";
import { InputAvatar } from "../InputAvatar";
import { MaterialIcon } from "../MaterialIcon";
import {
	FOCUSED_SOURCE,
	SELECTED_SOURCE,
	SOURCE_CARD,
	UNSELECTED_SOURCE,
} from "./source-card-classes";
import type { ApplicationInputCardProps } from "./types";

function describeInput(
	input: InputOption,
	selected: boolean,
	detail?: ChannelInput,
) {
	const capture = deviceSourceOf(detail);
	if (selected && capture)
		return `Channels ${capture.firstChannel}–${capture.firstChannel + 1}`;
	if (selected) return "Application audio";
	return input.detail ?? "Not selected";
}

export function ApplicationInputCard({
	input,
	selected,
	focused,
	detail,
	onFocus,
	onAddInput,
	onRemoveInput,
}: ApplicationInputCardProps) {
	const description = describeInput(input, selected, detail);
	return (
		<div
			className={`${SOURCE_CARD} ${selected ? SELECTED_SOURCE : UNSELECTED_SOURCE} ${focused ? FOCUSED_SOURCE : ""}`}
		>
			<button
				type="button"
				aria-pressed={selected}
				title={input.name}
				data-testid="input-option"
				onClick={() => {
					onFocus(input.id);
					if (selected) {
						onRemoveInput(input.id);
					} else {
						onAddInput(input.id);
					}
				}}
				className="flex w-full min-w-0 flex-col gap-2 rounded-xl p-3 text-left transition-colors hover:bg-surface-container-high"
			>
				<InputAvatar
					name={input.name}
					icon={input.icon}
					alt=""
					className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-surface-container-high"
					imageClassName="h-6 w-6 object-contain"
					fallback={
						<MaterialIcon
							name="window"
							className="text-lg text-on-surface-variant"
						/>
					}
				/>
				<span className="w-full truncate text-xs font-medium text-on-surface">
					{input.name}
				</span>
				<span className="w-full truncate pr-6 text-[10px] text-on-surface-variant">
					{description}
				</span>
			</button>
			{selected && (
				<>
					<span className="pointer-events-none absolute right-2 top-2 text-primary">
						<MaterialIcon name="check_circle" className="text-sm" />
					</span>
					<button
						type="button"
						aria-label={`Audio settings for ${input.name}`}
						onClick={() => onFocus(input.id)}
						className="absolute bottom-2 right-2 flex h-5 w-5 items-center justify-center rounded-md text-primary hover:bg-primary/10"
					>
						<MaterialIcon name="tune" className="!text-base" />
					</button>
				</>
			)}
		</div>
	);
}
