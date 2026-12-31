import {
	describeMicrophone,
	type MicrophoneActivity,
	type MicrophoneOption,
} from "../../lib/microphone-options";
import { MicrophoneCard } from "./MicrophoneCard";
import { NoMicrophones } from "./NoMicrophones";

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
	if (options.length === 0) return <NoMicrophones />;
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
