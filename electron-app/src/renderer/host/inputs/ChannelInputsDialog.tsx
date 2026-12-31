import { useState } from "react";
import { Modal } from "../../ui/Modal";
import { ModalHeader } from "../../ui/ModalHeader";
import { pluralize } from "../../ui/utils";
import type { Channel } from "../channels/channel-types";
import { useChannelActions } from "../channels/use-channels-context";
import { usePermissions } from "../recording-setup/permissions-context";
import { AppPicker } from "./apps/AppPicker";
import { type InputTab, InputTypeTabs } from "./InputTypeTabs";
import { MicrophoneSelection } from "./MicrophoneSelection";
import { OpenRecordingSetup } from "./OpenRecordingSetup";

interface ChannelInputsDialogProps {
	channel: Channel;
	onClose: () => void;
}

const INPUT_SELECTION_PANEL =
	"h-[min(680px,90dvh)] w-[min(1180px,94vw)] max-w-none max-h-none overflow-hidden rounded-xl border border-outline-variant/15 bg-surface-low shadow-lg backdrop:bg-surface-lowest/80";

export function ChannelInputsDialog({
	channel,
	onClose,
}: ChannelInputsDialogProps) {
	const { addMicrophone, removeInput } = useChannelActions();
	const permissions = usePermissions();
	const [tab, setTab] = useState<InputTab>("applications");
	const blocked = permissions?.blocked ?? false;
	const microphonesEnabled = permissions?.status.supported ?? true;
	const showMicrophones = microphonesEnabled && tab === "microphones";

	const tabPanelProps = {
		role: "tabpanel",
		"aria-labelledby": `input-tab-${tab}`,
	};

	if (blocked && !microphonesEnabled)
		return <OpenRecordingSetup onClose={onClose} />;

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
				<div
					id="input-tab-panel"
					{...(microphonesEnabled && tabPanelProps)}
					className="min-h-0 flex-1 overflow-y-auto sm:grid sm:grid-cols-[minmax(0,1fr)_270px] sm:overflow-hidden"
				>
					{showMicrophones ? (
						<MicrophoneSelection
							selectedInputs={channel.inputs}
							onAdd={(device, inputChannel) =>
								addMicrophone(channel.id, device, inputChannel)
							}
							onRemove={(sourceId) => removeInput(channel.id, sourceId)}
						/>
					) : (
						<AppPicker
							channel={channel}
							blocked={blocked}
							onShowSetup={permissions?.showSetup}
						/>
					)}
				</div>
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
							{channel.inputs.length}{" "}
							{pluralize(channel.inputs.length, "input")} selected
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
