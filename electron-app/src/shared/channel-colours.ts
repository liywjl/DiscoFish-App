import {
	CHANNEL_THEMES,
	type ChannelTheme,
	getChannelTheme,
	themeIndicatorColour,
	themeTextColour,
} from "./channel-themes";

const THEME_COLOUR_NAMES: Record<ChannelTheme["ink"], string> = {
	"#ff6240": "Orange",
	"#ffe600": "Yellow",
	"#a6ff00": "Lime",
	"#00ffd1": "Turquoise",
	"#00e3fd": "Cyan",
	"#5285ff": "Blue",
	"#bf66ff": "Purple",
	"#e950ff": "Pink",
	"#ff4fe0": "Pink",
	"#ff39c8": "Pink",
};

const PLAIN_COLOUR_THEME_IDS: ChannelTheme["id"][] = [
	"sardines",
	"surf",
	"sonar",
	"chart",
	"pool",
	"riviera",
	"disco",
	"sunset",
];

export const PLAIN_COLOURS = PLAIN_COLOUR_THEME_IDS.map((themeId) => {
	const { colourName, value } = getChannelAppearance({ theme: themeId });
	return { themeId, name: colourName, value };
});

export function getChannelAppearance(channel: { theme: string }) {
	const theme = getChannelTheme(channel.theme) ?? CHANNEL_THEMES[0];
	return {
		name: theme.name,
		colourName: THEME_COLOUR_NAMES[theme.ink],
		value: themeIndicatorColour(theme),
		background: theme.background,
		foreground: themeTextColour(theme),
		theme,
	};
}
