export const CHANNEL_THEMES = [
	{
		id: "jelly",
		name: "Jelly after hours",
		family: "After dark",
		background: "#150b2c",
		ink: "#e950ff",
		accent: "#a6ff00",
	},
	{
		id: "sardines",
		name: "Sardine social club",
		family: "Oddities",
		background: "#160c25",
		ink: "#ff6240",
		accent: "#00e3fd",
	},
	{
		id: "sunset",
		name: "Sunset transmission",
		family: "Neon coast",
		background: "#200b29",
		ink: "#ff39c8",
		accent: "#ffe600",
	},
	{
		id: "sonar",
		name: "Sub bass",
		family: "After dark",
		background: "#061c20",
		ink: "#a6ff00",
		accent: "#00e3fd",
	},
	{
		id: "reef",
		name: "Coral chorus",
		family: "Open water",
		background: "#0b1233",
		ink: "#ff4fe0",
		accent: "#ffe600",
	},
	{
		id: "disco",
		name: "Disco pearl",
		family: "After dark",
		background: "#150e30",
		ink: "#bf66ff",
		accent: "#00e3fd",
	},
	{
		id: "pool",
		name: "Poolside FM",
		family: "Neon coast",
		background: "#071d29",
		ink: "#00e3fd",
		accent: "#ff6240",
	},
	{
		id: "kraken",
		name: "Kraken house",
		family: "Oddities",
		background: "#101c16",
		ink: "#a6ff00",
		accent: "#ff39c8",
	},
	{
		id: "chart",
		name: "Off the charts",
		family: "Open water",
		background: "#081c25",
		ink: "#00ffd1",
		accent: "#ffe600",
	},
	{
		id: "moon",
		name: "Moon tide",
		family: "After dark",
		background: "#0b1029",
		ink: "#00e3fd",
		accent: "#bf66ff",
	},
	{
		id: "surf",
		name: "Surf wax",
		family: "Neon coast",
		background: "#15102b",
		ink: "#ffe600",
		accent: "#00e3fd",
	},
	{
		id: "biolume",
		name: "Electric plankton",
		family: "After dark",
		background: "#061c26",
		ink: "#00ffd1",
		accent: "#5285ff",
	},
	{
		id: "sail",
		name: "Sail away",
		family: "Open water",
		background: "#161027",
		ink: "#ff6240",
		accent: "#ffe600",
	},
	{
		id: "shell",
		name: "Shell selecta",
		family: "Neon coast",
		background: "#210c2b",
		ink: "#ff39c8",
		accent: "#00e3fd",
	},
	{
		id: "current",
		name: "Liquid frequency",
		family: "Open water",
		background: "#061c22",
		ink: "#00ffd1",
		accent: "#ff39c8",
	},
	{
		id: "angler",
		name: "Deep cuts",
		family: "After dark",
		background: "#100c26",
		ink: "#bf66ff",
		accent: "#a6ff00",
	},
	{
		id: "nautilus",
		name: "Spiral sessions",
		family: "Oddities",
		background: "#190d24",
		ink: "#ff6240",
		accent: "#00e3fd",
	},
	{
		id: "lagoon",
		name: "Lagoon laser",
		family: "Open water",
		background: "#071925",
		ink: "#00e3fd",
		accent: "#a6ff00",
	},
	{
		id: "crab",
		name: "Crab rave",
		family: "Oddities",
		background: "#200d24",
		ink: "#ff39c8",
		accent: "#ffe600",
	},
	{
		id: "riviera",
		name: "Riviera afterglow",
		family: "Neon coast",
		background: "#0d1230",
		ink: "#5285ff",
		accent: "#ffe600",
	},
] as const;

export type ChannelTheme = (typeof CHANNEL_THEMES)[number];
export const families = [
	"All themes",
	"After dark",
	"Neon coast",
	"Open water",
	"Oddities",
] as const;
export type ThemeFamily = (typeof families)[number];

export function getChannelTheme(value: unknown): ChannelTheme | undefined {
	return CHANNEL_THEMES.find((theme) => theme.id === value);
}

export function randomChannelTheme(channels: { theme?: string | null }[] = []) {
	const used = new Set(channels.map((channel) => channel.theme));
	const unused = CHANNEL_THEMES.filter((theme) => !used.has(theme.id));
	const choices = unused.length > 0 ? unused : CHANNEL_THEMES;
	return choices[Math.floor(Math.random() * choices.length)];
}

function luminance(hex: string) {
	const [red, green, blue] = [1, 3, 5].map((offset) => {
		const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
		return channel <= 0.04045
			? channel / 12.92
			: ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function colourContrast(first: string, second: string) {
	const values = [luminance(first), luminance(second)];
	return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

export function themeTextColour(theme: ChannelTheme) {
	if (colourContrast(theme.ink, theme.background) >= 4.5) return theme.ink;
	const dark = "#101514";
	const light = "#f5f4ec";
	return colourContrast(dark, theme.background) >
		colourContrast(light, theme.background)
		? dark
		: light;
}

export function themeIndicatorColour(theme: ChannelTheme) {
	if (colourContrast(theme.ink, "#171c22") >= 4.5) return theme.ink;
	if (colourContrast(theme.accent, "#171c22") >= 4.5) return theme.accent;
	return theme.background;
}
