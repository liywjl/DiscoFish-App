import { MaterialIcon } from "../../../ui/MaterialIcon";
import {
	describeMicrophone,
	type MicrophoneActivity,
	type MicrophoneOption,
} from "../microphone-options";
import { MicrophoneCard } from "./MicrophoneCard";

interface MicrophoneGridProps {
	options: MicrophoneOption[];
	activity: MicrophoneActivity;
	focusedId?: string;
	onToggle: (option: MicrophoneOption) => void;
	onFocus: (id: string) => void;
}

export function MicrophoneGrid({
	options,
	activity,
	focusedId,
	onToggle,
	onFocus,
}: MicrophoneGridProps) {
	if (options.length === 0)
		return (
			<div className="flex min-h-48 flex-col items-center justify-center text-center text-on-surface-variant">
				<MaterialIcon name="mic_off" className="mb-3" />
				<p>No microphones detected</p>
				<p className="mt-2 text-sm">Connect a microphone or audio interface.</p>
			</div>
		);
	return (
		<>
			<div
				className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-2"
				data-testid="microphone-grid"
			>
				{options.map((option) => (
					<MicrophoneCard
						key={option.id}
						option={option}
						description={describeMicrophone(option, activity)}
						focused={focusedId === option.id}
						busy={activity.pendingId !== null}
						onToggle={onToggle}
						onFocus={onFocus}
					/>
				))}
			</div>
			<p className="mt-4 text-xs text-on-surface-variant">
				Select one or more inputs to share with this channel.
			</p>
		</>
	);
}
