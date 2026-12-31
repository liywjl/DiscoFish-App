import {
	CHANNEL_THEMES,
	type ChannelTheme,
	getChannelTheme,
	themeIndicatorColour,
	themeTextColour,
} from "./channel-themes";

// Accepted from older hosts; the UI only offers illustrated themes.
const CHANNEL_COLOURS = [
	{ name: "Red", value: "#ef4444" },
	{ name: "Green", value: "#22c55e" },
	{ name: "Blue", value: "#3b82f6" },
	{ name: "Amber", value: "#f59e0b" },
	{ name: "Purple", value: "#a855f7" },
	{ name: "Pink", value: "#ec4899" },
] as const;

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

export function isChannelColour(value: unknown): value is string {
	return (
		CHANNEL_COLOURS.some((colour) => colour.value === value) ||
		CHANNEL_THEMES.some((theme) => theme.ink === value)
	);
}

export function getChannelColour(value: unknown, index = 0) {
	const theme = CHANNEL_THEMES.find((theme) => theme.ink === value);
	if (theme) return { name: THEME_COLOUR_NAMES[theme.ink], value: theme.ink };
	return (
		CHANNEL_COLOURS.find((colour) => colour.value === value) ??
		CHANNEL_COLOURS[index % CHANNEL_COLOURS.length]
	);
}

export function getChannelAppearance(
	channel: { color?: string; theme?: string | null },
	index = 0,
) {
	const theme =
		getChannelTheme(channel.theme) ??
		CHANNEL_THEMES[Math.max(0, index) % CHANNEL_THEMES.length];
	return {
		name: theme.name,
		colourName: THEME_COLOUR_NAMES[theme.ink],
		value: themeIndicatorColour(theme),
		background: theme.background,
		foreground: themeTextColour(theme),
		theme,
	};
}
