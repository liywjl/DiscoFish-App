import { PlainPartyMode } from "./PlainPartyMode";
import { ThemedPartyMode } from "./ThemedPartyMode";
import type { PartyModeProps } from "./types";

export function ChannelPartyMode({
	animatedThemes,
	...props
}: PartyModeProps & { animatedThemes: boolean }) {
	if (animatedThemes) return <ThemedPartyMode {...props} />;
	return <PlainPartyMode {...props} />;
}
