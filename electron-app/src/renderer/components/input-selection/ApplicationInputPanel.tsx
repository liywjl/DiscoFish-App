import { useState } from "react";
import { ApplicationInputList } from "./ApplicationInputList";
import { AudioSettingsSidebar } from "./AudioSettingsSidebar";
import type { ApplicationInputPanelProps } from "./types";

export function ApplicationInputPanel({
	blocked,
	isLoading,
	onShowSetup,
	availableInputs,
	selectedInputs,
	selectedDetails,
	onAddInput,
	onRemoveInput,
	onSetInputDevice,
}: ApplicationInputPanelProps) {
	const [focusedId, setFocusedId] = useState<string | null>(null);
	const focused =
		availableInputs.find((input) => input.id === focusedId) ??
		availableInputs.find((input) => selectedInputs.includes(input.id));
	const showSettings = focused && !isLoading && !blocked;

	return (
		<>
			<section
				className="min-w-0 p-4 sm:overflow-y-auto"
				data-testid="inputs-list"
				aria-label="Available inputs"
			>
				<ApplicationInputList
					blocked={blocked}
					isLoading={isLoading}
					onShowSetup={onShowSetup}
					availableInputs={availableInputs}
					selectedInputs={selectedInputs}
					selectedDetails={selectedDetails}
					focusedInputId={focused?.id}
					onFocus={setFocusedId}
					onAddInput={onAddInput}
					onRemoveInput={onRemoveInput}
				/>
			</section>
			<AudioSettingsSidebar
				input={showSettings ? focused : undefined}
				selectedInputs={selectedInputs}
				selectedDetails={selectedDetails}
				onSetInputDevice={onSetInputDevice}
			/>
		</>
	);
}
