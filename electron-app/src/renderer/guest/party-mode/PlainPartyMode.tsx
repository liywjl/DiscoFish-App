import { getChannelAppearance } from "../../../shared/channel-colours";
import { colourContrast } from "../../../shared/channel-themes";
import { PartyDisplay } from "./PartyDisplay";
import type { PartyViewProps } from "./types";

const DARK_TEXT = "#101514";
const LIGHT_TEXT = "#ffffff";
const MIN_TEXT_CONTRAST = 4.5;

function readableTextOn(background: string) {
	return colourContrast(background, DARK_TEXT) >= MIN_TEXT_CONTRAST
		? DARK_TEXT
		: LIGHT_TEXT;
}

export function PlainPartyMode(display: PartyViewProps) {
	const { colourName, theme } = getChannelAppearance(display.channel);
	return (
		<PartyDisplay
			{...display}
			themeName={colourName}
			background={theme.ink}
			foreground={readableTextOn(theme.ink)}
		/>
	);
}
