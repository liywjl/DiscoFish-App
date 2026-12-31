import { describe, expect, it, vi } from "vitest";
import {
	getChannelAppearance,
	getChannelColour,
	isChannelColour,
	PLAIN_COLOURS,
} from "./channel-colours";
import {
	CHANNEL_THEMES,
	colourContrast,
	getChannelTheme,
	randomChannelTheme,
} from "./channel-themes";

describe("channel theme palettes", () => {
	it("gives every theme its own id", () => {
		const ids = CHANNEL_THEMES.map((theme) => theme.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
	it("gives every theme readable text and a visible indicator", () => {
		for (const theme of CHANNEL_THEMES) {
			const appearance = getChannelAppearance({ theme: theme.id });
			expect(
				colourContrast(appearance.foreground, appearance.background),
				theme.name,
			).toBeGreaterThanOrEqual(4.5);
			expect(
				colourContrast(appearance.value, "#171c22"),
				theme.name,
			).toBeGreaterThanOrEqual(4.5);
			expect(isChannelColour(theme.ink)).toBe(true);
			expect(getChannelColour(theme.ink).value).toBe(theme.ink);
		}
	});
	it("renders illustrated fallbacks for legacy colours and unknown themes", () => {
		expect(
			getChannelAppearance({ color: "#3b82f6", theme: "unknown" }),
		).toMatchObject({
			name: CHANNEL_THEMES[0].name,
			background: CHANNEL_THEMES[0].background,
			theme: CHANNEL_THEMES[0],
		});
		expect(getChannelAppearance({ theme: null })).toMatchObject({
			name: CHANNEL_THEMES[0].name,
			theme: CHANNEL_THEMES[0],
		});
		expect(getChannelTheme("url(https://invalid)")).toBeUndefined();
	});
});

it("randomises across the selectable themes and prefers unused ones", () => {
	const random = vi.spyOn(Math, "random");
	try {
		random.mockReturnValue(0);
		expect(randomChannelTheme()).toBe(CHANNEL_THEMES[0]);
		expect(randomChannelTheme([{ theme: CHANNEL_THEMES[0].id }])).toBe(
			CHANNEL_THEMES[1],
		);
		random.mockReturnValue(0.999);
		expect(randomChannelTheme()).toBe(CHANNEL_THEMES.at(-1));
		expect(
			randomChannelTheme(CHANNEL_THEMES.map((theme) => ({ theme: theme.id }))),
		).toBe(CHANNEL_THEMES.at(-1));
	} finally {
		random.mockRestore();
	}
});

it("offers each plain colour once, by its colour name", () => {
	const names = PLAIN_COLOURS.map((colour) => colour.name);
	expect(new Set(names).size).toBe(names.length);
	for (const { themeId, name, value } of PLAIN_COLOURS) {
		expect(getChannelTheme(themeId)?.ink).toBe(value);
		expect(getChannelColour(value).name).toBe(name);
	}
});

it("has a plain colour for every theme", () => {
	const names = PLAIN_COLOURS.map((colour) => colour.name);
	for (const theme of CHANNEL_THEMES)
		expect(names).toContain(getChannelColour(theme.ink).name);
});
