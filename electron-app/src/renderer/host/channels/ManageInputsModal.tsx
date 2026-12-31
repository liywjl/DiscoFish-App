import { useState } from "react";
import type { ChannelInput } from "../../../shared/channel-input";
import { Modal } from "../../ui/Modal";
import { ModalHeader } from "../../ui/ModalHeader";
import { pluralize } from "../../ui/utils";
import { normalizeChannelName } from "./channel-name";
import { PendingRemovalList } from "./PendingRemovalList";

export interface ManageInputsModalProps {
	onClose: () => void;
	inputs: ChannelInput[];
	channelName: string;
	onRenameChannel: (name: string) => void;
	onRemoveInput: (sourceId: string) => void;
}

const OVERFLOW_PANEL =
	"w-[min(980px,92vw)] h-[min(640px,86vh)] max-w-none max-h-none open:flex flex-col rounded-xl bg-surface-low overflow-hidden border border-outline-variant/15 shadow-lg backdrop:bg-surface-lowest/80";
const CLOSE_BUTTON =
	"rounded-xl border border-outline/20 bg-surface-container-low hover:bg-surface-container-high p-2 text-on-surface-variant hover:text-on-surface transition-colors shrink-0";
const UPDATE_BUTTON =
	"rounded-lg px-8 py-2.5 text-sm font-bold text-on-primary bg-primary hover:bg-primary-dim transition-colors shrink-0 disabled:opacity-50";

export function ManageInputsModal({
	onClose,
	inputs,
	channelName,
	onRenameChannel,
	onRemoveInput,
}: ManageInputsModalProps) {
	const [pendingRemovals, setPendingRemovals] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const [nameDraft, setNameDraft] = useState(channelName);
	const nextName = normalizeChannelName(nameDraft);
	const nameChanged = nextName !== channelName;
	const hasChanges = pendingRemovals.size > 0 || nameChanged;
	const remainingCount = inputs.filter(
		(input) => !pendingRemovals.has(input.streamId),
	).length;

	function toggleRemoval(streamId: string) {
		setPendingRemovals((previous) => {
			const next = new Set(previous);
			if (!next.delete(streamId)) next.add(streamId);
			return next;
		});
	}

	function applyChanges() {
		if (nameChanged) onRenameChannel(nextName);
		for (const streamId of pendingRemovals) onRemoveInput(streamId);
		onClose();
	}

	return (
		<Modal
			label="Manage channel inputs"
			testId="overflow-modal"
			onClose={onClose}
			className={OVERFLOW_PANEL}
		>
			<div className="flex flex-col gap-3 border-b border-outline/20 bg-surface-high px-6 py-4 shrink-0">
				<ModalHeader
					className="flex items-center justify-between gap-3"
					close={{
						onClose,
						className: CLOSE_BUTTON,
						testId: "close-overflow-modal-button",
					}}
				>
					<div>
						<div className="text-xl font-bold text-on-surface">
							Channel inputs
						</div>
						<p className="text-sm text-on-surface-variant">
							Rename the channel, or tap inputs to mark them for removal
						</p>
					</div>
				</ModalHeader>
				<label className="block">
					<span className="sr-only">Channel name</span>
					<input
						type="text"
						value={nameDraft}
						onChange={(event) => setNameDraft(event.target.value)}
						className="input-void w-full max-w-md"
						placeholder="Channel name"
						data-testid="overflow-channel-name-input"
					/>
				</label>
			</div>

			<div
				className="flex-1 overflow-y-auto p-4"
				data-testid="overflow-inputs-list"
			>
				<PendingRemovalList
					inputs={inputs}
					pendingRemovals={pendingRemovals}
					onToggle={toggleRemoval}
				/>
			</div>

			<div className="border-t border-outline/20 bg-surface-lowest px-6 py-4 flex justify-between items-center shrink-0">
				<div className="flex items-center gap-3 min-w-0">
					<div className="h-2 w-2 rounded-full shrink-0 bg-secondary" />
					<div className="text-sm font-medium text-on-surface truncate">
						{remainingCount} {pluralize(remainingCount, "input")} in channel
						{pendingRemovals.size > 0 && (
							<span className="ml-2 text-on-surface-variant">
								({pendingRemovals.size} pending{" "}
								{pluralize(pendingRemovals.size, "removal")})
							</span>
						)}
					</div>
				</div>
				<button
					type="button"
					className={UPDATE_BUTTON}
					onClick={applyChanges}
					disabled={!hasChanges}
					data-testid="update-button"
				>
					Update
				</button>
			</div>
		</Modal>
	);
}
