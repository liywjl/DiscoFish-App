import { getChannelColour } from "../../../shared/channel-colours";
import { colourContrast } from "../../../shared/channel-themes";
import { PartyDisplay } from "./PartyDisplay";
import type { PartyModeProps } from "./types";

const DARK_TEXT = "#101514";
const LIGHT_TEXT = "#ffffff";
const MIN_TEXT_CONTRAST = 4.5;

function readableTextOn(background: string) {
	return colourContrast(background, DARK_TEXT) >= MIN_TEXT_CONTRAST
		? DARK_TEXT
		: LIGHT_TEXT;
}

export function PlainPartyMode({ channels, ...display }: PartyModeProps) {
	const colour = getChannelColour(
		display.channel.color,
		channels.indexOf(display.channel),
	);
	return (
		<PartyDisplay
			{...display}
			themeName={colour.name}
			background={colour.value}
			foreground={readableTextOn(colour.value)}
		/>
	);
}
