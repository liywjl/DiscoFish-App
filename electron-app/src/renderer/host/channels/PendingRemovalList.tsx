import type { ChannelInput } from "../../../shared/channel-input";
import { NoChannelInputs } from "./NoChannelInputs";
import { PendingRemovalOption } from "./PendingRemovalOption";

interface PendingRemovalListProps {
	inputs: ChannelInput[];
	pendingRemovals: ReadonlySet<string>;
	onToggle: (streamId: string) => void;
}

export function PendingRemovalList({
	inputs,
	pendingRemovals,
	onToggle,
}: PendingRemovalListProps) {
	if (inputs.length === 0) return <NoChannelInputs />;
	return (
		<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
			{inputs.map((input) => (
				<PendingRemovalOption
					key={input.streamId}
					input={input}
					pending={pendingRemovals.has(input.streamId)}
					onToggle={onToggle}
				/>
			))}
		</div>
	);
}
