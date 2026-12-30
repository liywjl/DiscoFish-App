import {
	CHANNEL_THEMES,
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

export function isChannelColour(value: unknown): value is string {
	return (
		CHANNEL_COLOURS.some((colour) => colour.value === value) ||
		CHANNEL_THEMES.some((theme) => theme.ink === value)
	);
}

export function getChannelColour(value: unknown, index = 0) {
	const theme = CHANNEL_THEMES.find((theme) => theme.ink === value);
	if (theme) return { name: theme.name, value: theme.ink };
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
		value: themeIndicatorColour(theme),
		background: theme.background,
		foreground: themeTextColour(theme),
		theme,
	};
}
