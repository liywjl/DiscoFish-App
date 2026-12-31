import type { ChannelInput } from "../../../shared/channel-input";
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
	if (inputs.length === 0)
		return (
			<div className="flex flex-col items-center justify-center h-full text-center">
				<div className="rounded-full bg-surface-container-low p-6 mb-4">
					<svg
						aria-hidden="true"
						xmlns="http://www.w3.org/2000/svg"
						width="48"
						height="48"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
						className="text-outline"
					>
						<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
						<path d="M19 10v2a7 7 0 0 1-14 0v-2" />
						<line x1="12" y1="19" x2="12" y2="22" />
					</svg>
				</div>
				<p className="text-on-surface text-lg font-medium">
					No inputs in this channel
				</p>
				<p className="text-on-surface-variant max-w-sm mt-2">
					Add audio sources to start streaming
				</p>
			</div>
		);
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
