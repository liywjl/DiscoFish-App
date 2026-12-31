import { useState } from "react";
import { Modal } from "../../../ui/Modal";
import { ModalHeader } from "../../../ui/ModalHeader";
import { pluralize } from "../../../ui/utils";
import { MicrophoneSelection } from "../MicrophoneSelection";
import { ApplicationInputPanel } from "./ApplicationInputPanel";
import { InputPanelFrame } from "./InputPanelFrame";
import { InputTypeTabs } from "./InputTypeTabs";
import type { InputSelectionDialogProps, InputTab } from "./types";

const INPUT_SELECTION_PANEL =
	"h-[min(680px,90dvh)] w-[min(1180px,94vw)] max-w-none max-h-none overflow-hidden rounded-xl border border-outline-variant/15 bg-surface-low shadow-lg backdrop:bg-surface-lowest/80";

export function InputSelectionDialog({
	onClose,
	availableInputs,
	selectedInputs,
	selectedDetails = [],
	onAddInput,
	onRemoveInput,
	onSetInputDevice,
	onAddMicrophone,
	isLoading = false,
	blocked,
	microphonesEnabled,
	onShowSetup,
}: InputSelectionDialogProps) {
	const [tab, setTab] = useState<InputTab>("applications");
	const addMicrophone =
		microphonesEnabled && tab === "microphones" ? onAddMicrophone : undefined;

	return (
		<Modal
			label="Select inputs"
			testId="input-selection-modal"
			onClose={onClose}
			className={INPUT_SELECTION_PANEL}
		>
			<div className="flex h-full flex-col" data-testid="modal-content">
				<ModalHeader
					className="flex shrink-0 items-center justify-between gap-4 bg-surface-high px-5 py-4 sm:px-6"
					close={{
						onClose,
						className:
							"btn-secondary flex h-10 w-10 shrink-0 items-center justify-center p-2 text-on-surface-variant",
						testId: "close-modal-button",
					}}
				>
					<div className="min-w-0">
						<h2 className="font-display text-xl font-semibold tracking-tight text-on-surface">
							Select Inputs
						</h2>
						<p className="mt-0.5 text-sm text-on-surface-variant">
							Choose the audio sources for this channel
						</p>
					</div>
				</ModalHeader>
				{microphonesEnabled && <InputTypeTabs tab={tab} onChange={setTab} />}
				<InputPanelFrame tab={microphonesEnabled ? tab : undefined}>
					{addMicrophone ? (
						<MicrophoneSelection
							selectedInputs={selectedDetails}
							onAdd={addMicrophone}
							onRemove={onRemoveInput}
						/>
					) : (
						<ApplicationInputPanel
							blocked={blocked}
							isLoading={isLoading}
							onShowSetup={onShowSetup}
							availableInputs={availableInputs}
							selectedInputs={selectedInputs}
							selectedDetails={selectedDetails}
							onAddInput={onAddInput}
							onRemoveInput={onRemoveInput}
							onSetInputDevice={onSetInputDevice}
						/>
					)}
				</InputPanelFrame>
				<footer
					className="flex shrink-0 items-center justify-between gap-3 border-t border-outline/20 bg-surface-low px-5 py-4 sm:px-6"
					data-testid="modal-footer"
				>
					<div className="flex items-center gap-2">
						<span className="h-2 w-2 rounded-full bg-primary" />
						<span
							className="text-sm font-medium text-on-surface"
							data-testid="selected-count"
						>
							{selectedInputs.length}{" "}
							{pluralize(selectedInputs.length, "input")} selected
						</span>
					</div>
					<button
						type="button"
						className="btn-primary px-8 py-2.5"
						onClick={onClose}
						data-testid="done-button"
					>
						Done
					</button>
				</footer>
			</div>
		</Modal>
	);
}
