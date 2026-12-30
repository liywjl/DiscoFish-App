import { useState } from "react";
import type {
	AudioInputDevice,
	ChannelInput,
} from "../../shared/channel-input";
import { useMicrophoneList } from "../hooks/useMicrophoneList";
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
import { MicrophoneCard } from "./microphones/MicrophoneCard";
import { MicrophoneSettingsPanel } from "./microphones/MicrophoneSettingsPanel";
import { NoMicrophones } from "./microphones/NoMicrophones";

export type AddMicrophone = (
	device: AudioInputDevice,
	inputChannel: number,
) => Promise<void>;

interface MicrophoneSelectionProps {
	selectedInputs: ChannelInput[];
	onAdd: AddMicrophone;
	onRemove: (sourceId: string) => void | Promise<void>;
}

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
	const activity = {
		pendingId,
		activeStreamIds: list?.activeStreamIds ?? [],
	};
	const options = microphoneOptions(list?.devices ?? [], selectedInputs);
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
				{list && options.length === 0 && <NoMicrophones />}
				<div
					className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-2"
					data-testid="microphone-grid"
				>
					{options.map((option) => (
						<MicrophoneCard
							key={option.id}
							option={option}
							description={describeMicrophone(option, activity)}
							focused={focused?.id === option.id}
							busy={busy}
							onToggle={toggle}
							onFocus={setFocusedId}
						/>
					))}
				</div>
				{options.length > 0 && (
					<p className="mt-4 text-xs text-on-surface-variant">
						Select one or more inputs to share with this channel.
					</p>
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
				resumable={
					focused ? canResume(focused, activity.activeStreamIds) : false
				}
				busy={busy}
				onResume={resume}
				onToggle={toggle}
			/>
		</>
	);
}
