import type { CSSProperties } from "react";

const CHANNEL_ACCENT_BORDER_WIDTH = 4;

export function channelAccentBorder(colour: string): CSSProperties {
	return {
		borderLeftColor: colour,
		borderLeftWidth: CHANNEL_ACCENT_BORDER_WIDTH,
	};
}
