import { useState } from "react";
import type { ChannelInput } from "../../shared/channel-input";
import type { AudioInputDevice } from "../../shared/recorder-messages";
import {
	type MicrophoneList,
	useMicrophoneList,
} from "../hooks/useMicrophoneList";
import { getHostBridge } from "../lib/host-api";
import {
	canResume,
	describeMicrophone,
	type MicrophoneOption,
	microphoneOptions,
} from "../lib/microphone-options";
import { errorMessage } from "../lib/read-error";
import { MaterialIcon } from "./MaterialIcon";
import { MicrophoneAccessNotice } from "./microphones/MicrophoneAccessNotice";
import { MicrophoneGrid } from "./microphones/MicrophoneGrid";
import { MicrophoneSettingsPanel } from "./microphones/MicrophoneSettingsPanel";

export type AddMicrophone = (
	device: AudioInputDevice,
	inputChannel: number,
) => Promise<void>;

interface MicrophoneSelectionProps {
	selectedInputs: ChannelInput[];
	onAdd: AddMicrophone;
	onRemove: (sourceId: string) => void | Promise<void>;
}

const NOTHING_FOUND_YET: Pick<MicrophoneList, "devices" | "activeStreamIds"> = {
	devices: [],
	activeStreamIds: [],
};

export function MicrophoneSelection({
	selectedInputs,
	onAdd,
	onRemove,
}: MicrophoneSelectionProps) {
	const { list, listError, refresh } = useMicrophoneList();
	const [issue, setIssue] = useState("");
	const [pendingId, setPendingId] = useState<string | null>(null);
	const [focusedId, setFocusedId] = useState<string | null>(null);
	const busy = pendingId !== null;
	const { devices, activeStreamIds } = list ?? NOTHING_FOUND_YET;
	const activity = { pendingId, activeStreamIds };
	const options = microphoneOptions(devices, selectedInputs);
	const focused =
		options.find((option) => option.id === focusedId) ??
		options.find((option) => option.selected);
	const problem = issue || listError;

	async function perform(
		option: MicrophoneOption,
		change: () => void | Promise<void>,
	) {
		if (busy) return;
		setFocusedId(option.id);
		setPendingId(option.id);
		setIssue("");
		try {
			await change();
		} catch (error) {
			setIssue(errorMessage(error, "Could not start microphone capture."));
		} finally {
			setPendingId(null);
			refresh();
		}
	}

	function startCapture(option: MicrophoneOption) {
		if (option.device) return onAdd(option.device, option.channel);
	}

	function toggle(option: MicrophoneOption) {
		void perform(option, () =>
			option.selected ? onRemove(option.id) : startCapture(option),
		);
	}

	function resume(option: MicrophoneOption) {
		void perform(option, () => startCapture(option));
	}

	async function openSettings() {
		try {
			const open = getHostBridge()?.openSettings;
			if (!open)
				throw new Error(
					"Open System Settings → Privacy & Security → Microphone.",
				);
			await open("microphone");
		} catch (error) {
			setIssue(errorMessage(error, "Could not open System Settings."));
		}
	}

	return (
		<>
			<section
				className="min-w-0 p-4 sm:overflow-y-auto"
				aria-label="Available microphones"
			>
				<div className="mb-3 flex items-center justify-between gap-2">
					<div className="text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
						Microphones &amp; audio interfaces
					</div>
					<button
						type="button"
						className="btn-secondary p-2 text-xs"
						onClick={refresh}
						aria-label="Refresh microphones"
					>
						<MaterialIcon name="refresh" className="text-sm" />
					</button>
				</div>
				{!list && !listError && (
					<p role="status" className="py-8 text-sm text-on-surface-variant">
						Finding microphones…
					</p>
				)}
				<MicrophoneAccessNotice
					permission={list?.permission}
					onOpenSettings={() => void openSettings()}
				/>
				{problem && (
					<p role="alert" className="mb-4 text-sm text-rose-300">
						{problem}
					</p>
				)}
				{(list || options.length > 0) && (
					<MicrophoneGrid
						options={options}
						activity={activity}
						focusedId={focused?.id}
						onToggle={toggle}
						onFocus={setFocusedId}
					/>
				)}
				{busy && (
					<p role="status" className="mt-3 text-sm text-on-surface">
						Starting microphone… Check the macOS permission prompt if one
						appears.
					</p>
				)}
			</section>
			<MicrophoneSettingsPanel
				option={focused}
				description={focused ? describeMicrophone(focused, activity) : ""}
				resumable={focused ? canResume(focused, activeStreamIds) : false}
				busy={busy}
				onResume={resume}
				onToggle={toggle}
			/>
		</>
	);
}
