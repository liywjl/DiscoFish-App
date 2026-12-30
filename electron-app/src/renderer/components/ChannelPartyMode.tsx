import { PlainPartyMode } from "./party-mode/PlainPartyMode";
import { ThemedPartyMode } from "./party-mode/ThemedPartyMode";
import type { PartyModeProps } from "./party-mode/types";

export function ChannelPartyMode({
	animatedThemes,
	...props
}: PartyModeProps & { animatedThemes: boolean }) {
	if (animatedThemes) return <ThemedPartyMode {...props} />;
	return <PlainPartyMode {...props} />;
}
