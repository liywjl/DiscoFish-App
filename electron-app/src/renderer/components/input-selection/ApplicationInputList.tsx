import { ApplicationInputCard } from "./ApplicationInputCard";
import { BlockedApplicationInputs } from "./BlockedApplicationInputs";
import { LoadingApplicationInputs } from "./LoadingApplicationInputs";
import { NoApplicationInputs } from "./NoApplicationInputs";
import type { ApplicationInputListProps } from "./types";

export function ApplicationInputList({
	blocked,
	isLoading,
	onShowSetup,
	availableInputs,
	selectedInputs,
	selectedDetails,
	focusedInputId,
	onFocus,
	onAddInput,
	onRemoveInput,
}: ApplicationInputListProps) {
	if (blocked) return <BlockedApplicationInputs onShowSetup={onShowSetup} />;
	if (isLoading) return <LoadingApplicationInputs />;
	if (availableInputs.length === 0) return <NoApplicationInputs />;
	return (
		<>
			<div className="mb-3 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
				Available audio sources
			</div>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-2">
				{availableInputs.map((input) => (
					<ApplicationInputCard
						key={input.id}
						input={input}
						selected={selectedInputs.includes(input.id)}
						focused={focusedInputId === input.id}
						detail={selectedDetails.find(
							(detail) => (detail.sourceId ?? detail.streamId) === input.id,
						)}
						onFocus={onFocus}
						onAddInput={onAddInput}
						onRemoveInput={onRemoveInput}
					/>
				))}
			</div>
		</>
	);
}
