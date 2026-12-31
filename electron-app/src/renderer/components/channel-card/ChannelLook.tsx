import { useState } from "react";
import { getChannelAppearance } from "../../../shared/channel-colours";
import { useListenerSettings } from "../../lib/listener-settings-context";
import type { Channel } from "../../lib/types";
import { ChannelThemePicker } from "../channel-theme/ChannelThemePicker";
import { MaterialIcon } from "../MaterialIcon";
import { ChannelColourPicker } from "./ChannelColourPicker";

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
				<MaterialIcon name="palette" className="text-xl" />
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
