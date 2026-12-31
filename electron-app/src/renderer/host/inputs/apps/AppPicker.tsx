import { useState } from "react";
import { MaterialIcon } from "../../../ui/MaterialIcon";
import type { Channel } from "../../channels/channel-types";
import { findInput } from "../../channels/input-source";
import {
	useChannelActions,
	useChannelsState,
} from "../../channels/use-channels-context";
import { appliedCaptureKey } from "../device-capture";
import { AppAudioSettings } from "./AppAudioSettings";
import { AppList } from "./AppList";

interface AppPickerProps {
	channel: Channel;
	blocked: boolean;
	onShowSetup?: () => void;
}

export function AppPicker({ channel, blocked, onShowSetup }: AppPickerProps) {
	const { appOptions, isLoadingApps } = useChannelsState();
	const { addInput, removeInput, setInputDevice } = useChannelActions();
	const [focusedId, setFocusedId] = useState<string | null>(null);
	const focused =
		appOptions.find((app) => app.id === focusedId) ??
		appOptions.find((app) => findInput(channel.inputs, app.id));
	const showSettings = focused && !isLoadingApps && !blocked;
	const focusedInput = focused && findInput(channel.inputs, focused.id);

	function toggle(appId: string) {
		setFocusedId(appId);
		if (findInput(channel.inputs, appId)) {
			removeInput(channel.id, appId);
		} else {
			addInput(channel.id, appId);
		}
	}

	return (
		<>
			<section
				className="min-w-0 p-4 sm:overflow-y-auto"
				data-testid="inputs-list"
				aria-label="Available inputs"
			>
				<AppList
					apps={appOptions}
					inputs={channel.inputs}
					focusedId={focused?.id}
					blocked={blocked}
					isLoading={isLoadingApps}
					onShowSetup={onShowSetup}
					onToggle={toggle}
					onFocus={setFocusedId}
				/>
			</section>
			<aside
				className="min-w-0 border-t border-outline/20 bg-surface-high p-4 sm:overflow-y-auto sm:border-l sm:border-t-0"
				aria-label="Audio settings"
				data-testid="audio-settings-sidebar"
			>
				<div className="mb-4 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
					Audio settings
				</div>
				{showSettings ? (
					<AppAudioSettings
						key={appliedCaptureKey(focused.id, focusedInput)}
						app={focused}
						input={focusedInput}
						onSetInputDevice={(device, firstChannel) =>
							setInputDevice(channel.id, focused.id, device, firstChannel)
						}
					/>
				) : (
					<div className="py-5 text-center text-on-surface-variant">
						<MaterialIcon name="tune" className="mb-2" />
						<p className="text-sm">Select an input to see its audio options.</p>
					</div>
				)}
			</aside>
		</>
	);
}
