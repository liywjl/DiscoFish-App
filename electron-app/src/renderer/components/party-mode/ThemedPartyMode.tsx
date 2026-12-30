import { getChannelAppearance } from "../../../shared/channel-colours";
import { useThemeMotion } from "../../hooks/useThemeMotion";
import { InteractiveChannelArtwork } from "../channel-theme/InteractiveChannelArtwork";
import { ThemeMotionToggle } from "../channel-theme/ThemeMotionToggle";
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
