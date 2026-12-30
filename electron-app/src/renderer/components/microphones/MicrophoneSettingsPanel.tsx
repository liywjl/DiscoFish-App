import { FocusedMicrophone } from "./FocusedMicrophone";
import { NoMicrophoneFocused } from "./NoMicrophoneFocused";
import type { MicrophoneSettingsPanelProps } from "./types";

export function MicrophoneSettingsPanel({
	option,
	...settings
}: MicrophoneSettingsPanelProps) {
	return (
		<aside
			className="min-w-0 border-t border-outline/20 bg-surface-high p-4 sm:overflow-y-auto sm:border-l sm:border-t-0"
			aria-label="Microphone settings"
		>
			<div className="mb-4 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
				Audio settings
			</div>
			{option ? (
				<FocusedMicrophone option={option} {...settings} />
			) : (
				<NoMicrophoneFocused />
			)}
		</aside>
	);
}
