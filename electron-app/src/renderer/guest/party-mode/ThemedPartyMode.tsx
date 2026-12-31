import { getChannelAppearance } from "../../../shared/channel-colours";
import { InteractiveChannelArtwork } from "../../themes/InteractiveChannelArtwork";
import { ThemeMotionToggle } from "../../themes/ThemeMotionToggle";
import { useThemeMotion } from "../../themes/useThemeMotion";
import { PartyDisplay } from "./PartyDisplay";
import type { PartyModeProps } from "./types";

export function ThemedPartyMode({ channels, ...display }: PartyModeProps) {
	const { motionAllowed } = useThemeMotion();
	const { channel, isPlaying } = display;
	const appearance = getChannelAppearance(channel, channels.indexOf(channel));
	return (
		<PartyDisplay
			{...display}
			themeName={appearance.name}
			background={appearance.background}
			foreground={appearance.foreground}
			tools={<ThemeMotionToggle />}
			artwork={
				<InteractiveChannelArtwork
					listenerCount={channel.listenerCount}
					theme={appearance.theme}
					active={motionAllowed && isPlaying}
				/>
			}
		/>
	);
}
