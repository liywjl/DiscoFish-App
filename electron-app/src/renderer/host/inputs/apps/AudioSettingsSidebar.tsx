import type { ChannelInput } from "../../../../shared/channel-input";
import type { InputOption } from "../../channels/channel-types";
import type { SetInputDevice } from "../InputAudioSettings";
import { FocusedInputSettings } from "./FocusedInputSettings";
import { NoInputFocused } from "./NoInputFocused";

interface AudioSettingsSidebarProps {
	input?: InputOption;
	selectedInputs: string[];
	selectedDetails: ChannelInput[];
	onSetInputDevice?: SetInputDevice;
}

export function AudioSettingsSidebar({
	input,
	...settings
}: AudioSettingsSidebarProps) {
	return (
		<aside
			className="min-w-0 border-t border-outline/20 bg-surface-high p-4 sm:overflow-y-auto sm:border-l sm:border-t-0"
			aria-label="Audio settings"
			data-testid="audio-settings-sidebar"
		>
			<div className="mb-4 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
				Audio settings
			</div>
			{input ? (
				<FocusedInputSettings input={input} {...settings} />
			) : (
				<NoInputFocused />
			)}
		</aside>
	);
}
