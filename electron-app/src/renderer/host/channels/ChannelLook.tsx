import { useState } from "react";
import { getChannelAppearance } from "../../../shared/channel-colours";
import { MaterialIcon } from "../../ui/MaterialIcon";
import { useListenerSettings } from "../settings/listener-settings-context";
import { ChannelColourPicker } from "./ChannelColourPicker";
import { ChannelThemePicker } from "./ChannelThemePicker";
import type { Channel } from "./channel-types";

interface ChannelLookProps {
	channel: Channel;
	onSelectTheme: (themeId: string) => void;
}

export function ChannelLook({ channel, onSelectTheme }: ChannelLookProps) {
	const { animatedThemes } = useListenerSettings();
	const [isPicking, setIsPicking] = useState(false);
	const appearance = getChannelAppearance(channel);
	const kind = animatedThemes ? "Theme" : "Colour";
	const name = animatedThemes ? appearance.name : appearance.colourName;
	const Picker = animatedThemes ? ChannelThemePicker : ChannelColourPicker;

	return (
		<>
			<button
				type="button"
				className="channel-theme-trigger"
				style={{ color: appearance.value }}
				title={`${kind}: ${name}`}
				aria-label={`${kind} for ${channel.name}: ${name}`}
				onClick={() => setIsPicking(true)}
			>
				<MaterialIcon name="palette" />
			</button>
			{isPicking && (
				<Picker
					channel={channel}
					onSelectTheme={onSelectTheme}
					onClose={() => setIsPicking(false)}
				/>
			)}
		</>
	);
}
