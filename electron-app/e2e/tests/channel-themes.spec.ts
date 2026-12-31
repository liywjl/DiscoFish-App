import { join } from "node:path";
import {
	type BrowserContext,
	expect,
	type Locator,
	type Page,
	type Request,
	test,
	type WebSocketRoute,
} from "@playwright/test";
import { CHANNEL_THEMES } from "../../src/shared/channel-themes";
import { FakeHostChannels } from "../fixtures/fake-host-channels";
import { routeListenerSocket } from "../fixtures/listener-socket";

const HOST_RESPONSES: Record<string, unknown> = {
	"/api/host/windows": { windows: [], helperConnected: true },
	"/api/host/permissions": { supported: false, recording: "granted" },
	"/api/host/info": { ip: "192.168.1.42", devUiPort: 5174, prodUiPort: 3456 },
	"/api/host/p2p": { supported: false, host: { enabled: false } },
};

async function artworkSpeed(page: Page) {
	return page.getByTestId("channel-party-mode").evaluate((element) => {
		const animations = element.getAnimations({ subtree: true });
		return Math.max(
			1,
			...animations.map((animation) => animation.playbackRate),
		);
	});
}

async function visibleBounds(locator: Locator) {
	const bounds = await locator.boundingBox();
	if (!bounds) throw new Error(`${locator} is not visible`);
	return bounds;
}

async function capture(page: Page, name: string) {
	const directory = process.env.THEME_SCREENSHOTS_DIR;
	if (!directory) return;
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({
		path: join(directory, `${name}.png`),
		animations: "disabled",
	});
}

async function channelFixture(context: BrowserContext, animatedThemes = true) {
	const sockets = new Set<WebSocketRoute>();
	const broadcast = () => {
		const { channels } = host.snapshot();
		for (const socket of sockets)
			socket.send(JSON.stringify({ type: "channels", channels }));
	};
	const host: FakeHostChannels = new FakeHostChannels(
		[
			{
				id: "late",
				name: "Late night radio",
				color: "#ef4444",
				inputs: ["System audio"],
				inputDetails: [{ streamId: "music", name: "System audio", pid: 1 }],
				streamIds: ["music"],
			},
			{
				id: "sun",
				name: "Sunday slow jams",
				color: "#982e4e",
				theme: "sunset",
			},
		],
		{ listenerCounts: { late: 24, sun: 12 }, onChange: broadcast },
	);
	await routeListenerSocket(context, (route) => {
		sockets.add(route);
		route.send(JSON.stringify({ type: "listener_settings", animatedThemes }));
		broadcast();
		route.onClose(() => sockets.delete(route));
		route.onMessage((message) => {
			const request = JSON.parse(String(message));
			if (request.type === "subscribe")
				route.send(
					JSON.stringify({
						type: "subscribed",
						channelId: request.channelId,
						channelName: request.channelId,
						codec: "pcm",
					}),
				);
		});
	});
	const listenerSettings = (request: Request) => {
		if (request.method() === "POST") {
			animatedThemes = request.postDataJSON().animatedThemes;
			for (const socket of sockets)
				socket.send(
					JSON.stringify({ type: "listener_settings", animatedThemes }),
				);
		}
		return { animatedThemes };
	};
	await context.route("**/api/**", async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		const channelResponse = host.handle(path, request) ?? {};
		if (path === "/api/host/listener-settings") {
			await route.fulfill({ json: listenerSettings(request) });
			return;
		}
		await route.fulfill({ json: HOST_RESPONSES[path] ?? channelResponse });
	});
	return { channels: () => host.list() };
}

test("migrates plain channels, restores selected themes, and broadcasts to listeners", async ({
	page,
	context,
}) => {
	const fixture = await channelFixture(context);
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto("/host/advanced");
	const channel = page.getByTestId("channel-card").first();
	const trigger = channel.getByRole("button", {
		name: /Theme for Late night radio/,
	});
	await expect
		.poll(() =>
			CHANNEL_THEMES.some((theme) => theme.id === fixture.channels()[0].theme),
		)
		.toBe(true);
	const initialTheme = fixture.channels()[0].theme;
	await trigger.click();
	const picker = page.getByRole("dialog", { name: "Find your frequency." });
	await expect(picker.locator(".channel-theme-option")).toHaveCount(20);
	await picker
		.getByRole("button", { name: "Jelly after hours", exact: true })
		.click();
	await expect(
		picker.getByRole("heading", { name: "Late night radio" }),
	).toBeVisible();
	await capture(page, "desktop-picker");
	if (process.env.THEME_SCREENSHOTS_DIR) {
		await page.setViewportSize({ width: 1280, height: 1600 });
		await capture(page, "all-theme-palettes");
		await page.setViewportSize({ width: 1280, height: 900 });
	}
	await picker.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(trigger).toBeFocused();
	expect(fixture.channels()[0].theme).toBe(initialTheme);
	await trigger.click();
	await picker
		.getByRole("button", { name: "Jelly after hours", exact: true })
		.click();
	await picker.getByRole("button", { name: "Apply theme" }).click();
	await expect.poll(() => fixture.channels()[0].theme).toBe("jelly");
	await page.reload();
	await expect(trigger).toHaveAccessibleName(
		"Theme for Late night radio: Jelly after hours",
	);
	await expect(channel.getByTestId("channel-name-input")).toHaveValue(
		"Late night radio",
	);
	await capture(page, "desktop-host");
	expect(fixture.channels()[0].streamIds).toEqual(["music"]);
	const listener = await context.newPage();
	await listener.setViewportSize({ width: 390, height: 844 });
	await listener.goto("/");
	await listener
		.getByTestId("channel-option")
		.filter({ hasText: "Late night radio" })
		.click();
	await capture(listener, "phone-listener");
	await listener.getByTestId("show-channel-colour").click();
	const display = listener.getByTestId("channel-party-mode");
	await expect(display).toHaveCSS("background-color", "rgb(21, 11, 44)");
	await capture(listener, "phone-jelly-theme");
	await trigger.click();
	await picker
		.getByRole("button", { name: "Sardine social club", exact: true })
		.click();
	await picker.getByRole("button", { name: "Apply theme" }).click();
	await expect(display).toHaveCSS("background-color", "rgb(22, 12, 37)");
	await expect(display.getByRole("heading")).toHaveText("Late night radio");
	await expect(display.locator(".channel-artwork")).toBeVisible();
	await expect(
		display.getByRole("button", { name: "Pause", exact: true }),
	).toHaveCSS("color", "rgb(255, 255, 255)");
	await capture(listener, "phone-sardine-theme");
	await listener.emulateMedia({ reducedMotion: "reduce" });
	await expect(display.locator(".channel-artwork .slide")).toHaveCSS(
		"animation-name",
		"none",
	);
	await trigger.click();
	await expect(
		picker.getByRole("heading", { name: "Plain colours" }),
	).toHaveCount(0);
	await expect(
		picker.getByRole("button", { name: "Blue", exact: true }),
	).toHaveCount(0);
	await listener.close();
});

test("theme picker stays usable on a phone and respects motion and keyboard controls", async ({
	page,
	context,
}) => {
	await channelFixture(context);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/host/advanced");
	const trigger = page.getByRole("button", {
		name: /Theme for Late night radio/,
	});
	await trigger.click();
	const picker = page.getByRole("dialog", { name: "Find your frequency." });
	await picker
		.getByRole("button", { name: "Jelly after hours", exact: true })
		.click();
	await expect(
		picker.getByRole("switch", { name: "Theme animations" }),
	).toHaveCount(0);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await capture(page, "phone-picker");
	await expect(picker.locator(".channel-theme-preview .float")).toHaveCSS(
		"animation-name",
		"none",
	);
	await picker.getByRole("button", { name: "Oddities", exact: true }).click();
	await expect(picker.locator(".channel-theme-option")).toHaveCount(4);
	await expect(
		picker.getByRole("button", { name: "Apply theme" }),
	).toBeInViewport();
	expect(
		await picker.evaluate(
			(element) => element.scrollWidth <= element.clientWidth,
		),
	).toBe(true);
	await page.keyboard.press("Escape");
	await expect(picker).not.toBeVisible();
	await expect(trigger).toBeFocused();
});

test("every theme animates and the motion preference survives closing, reloads, and listener navigation", async ({
	page,
	context,
}) => {
	await channelFixture(context);
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto("/host/advanced");
	const trigger = page.getByRole("button", {
		name: /Theme for Late night radio/,
	});
	await trigger.click();
	const picker = page.getByRole("dialog", { name: "Find your frequency." });
	const artwork = picker.locator(".channel-theme-preview .channel-artwork");
	for (const theme of CHANNEL_THEMES) {
		await picker.getByRole("button", { name: theme.name, exact: true }).click();
		await picker
			.getByRole("button", { name: `Speed up ${theme.name} animation` })
			.press("Enter");
		await expect
			.poll(() =>
				artwork.evaluate((element) =>
					element
						.getAnimations({ subtree: true })
						.some(
							(animation) =>
								animation.playState === "running" &&
								animation.playbackRate > 1 &&
								Number(animation.currentTime) > 0,
						),
				),
			)
			.toBe(true);
	}
	await picker.getByRole("button", { name: "Apply theme" }).click();
	await page.goto("/");
	const channelOption = page
		.getByTestId("channel-option")
		.filter({ hasText: "Late night radio" });
	await channelOption.click();
	await page.getByTestId("show-channel-colour").click();
	const display = page.getByTestId("channel-party-mode");
	const listenerMotion = display.getByRole("switch", {
		name: "Theme animations",
	});
	await expect(listenerMotion).toBeChecked();
	await listenerMotion.click();
	await page.goto("/host/advanced");
	await trigger.click();
	await expect(artwork.locator(".rotate")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await picker.getByRole("button", { name: "Cancel", exact: true }).click();
	await trigger.click();
	await expect(artwork.locator(".rotate")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await page.reload();
	await trigger.click();
	await expect(artwork.locator(".rotate")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await page.goto("/");
	await channelOption.click();
	await page.getByTestId("show-channel-colour").click();
	await expect(listenerMotion).not.toBeChecked();
	await expect(display.locator(".rotate")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await listenerMotion.click();
	await expect(display.locator(".rotate")).toHaveCSS(
		"animation-play-state",
		"running",
	);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expect(listenerMotion).toBeDisabled();
	await expect(listenerMotion).not.toBeChecked();
	await expect(display.locator(".rotate")).toHaveCSS("animation-name", "none");
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await expect(listenerMotion).toBeEnabled();
	await expect(listenerMotion).toBeChecked();
	await listenerMotion.click();
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await expect(listenerMotion).not.toBeChecked();
});

test.describe("artwork interaction", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

	test("touch boosts ease back, keyboard works, and motion controls cancel boosts", async ({
		page,
		context,
	}) => {
		await channelFixture(context);
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await page.goto("/host/advanced");
		await page
			.getByRole("button", { name: /Theme for Late night radio/ })
			.click();
		const picker = page.getByRole("dialog", { name: "Find your frequency." });
		await picker
			.getByRole("button", { name: "Crab rave", exact: true })
			.click();
		const previewBoost = picker.getByRole("button", {
			name: "Speed up Crab rave animation",
		});
		await previewBoost.focus();
		await page.keyboard.press("Enter");
		await expect
			.poll(() =>
				previewBoost.evaluate((element) =>
					element
						.getAnimations({ subtree: true })
						.some((animation) => animation.playbackRate > 1),
				),
			)
			.toBe(true);
		await picker.getByRole("button", { name: "Apply theme" }).click();
		await page.goto("/");
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Late night radio" })
			.click();
		await page.getByTestId("show-channel-colour").click();
		const display = page.getByTestId("channel-party-mode");
		const boost = display.getByRole("button", {
			name: "Speed up Crab rave animation",
		});
		const motion = display.getByRole("switch", { name: "Theme animations" });
		await expect(boost).toBeInViewport();
		await boost.tap();
		await expect.poll(() => artworkSpeed(page)).toBeGreaterThan(2);
		for (let tap = 0; tap < 4; tap++) await boost.tap();
		expect(await artworkSpeed(page)).toBeLessThanOrEqual(3);
		await expect.poll(() => artworkSpeed(page)).toBe(1);
		await boost.focus();
		await page.keyboard.press("Space");
		await expect.poll(() => artworkSpeed(page)).toBeGreaterThan(1);
		await motion.click();
		await expect(boost).toBeDisabled();
		await expect.poll(() => artworkSpeed(page)).toBe(1);
		await expect(display.locator(".crab-step")).toHaveCSS(
			"animation-play-state",
			"paused",
		);
		await motion.click();
		await boost.tap();
		await expect.poll(() => artworkSpeed(page)).toBeGreaterThan(1);
		await page.emulateMedia({ reducedMotion: "reduce" });
		await expect(boost).toBeDisabled();
		await expect(display.locator(".crab-step")).toHaveCSS(
			"animation-name",
			"none",
		);
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await expect.poll(() => artworkSpeed(page)).toBe(1);
		await boost.tap();
		await display.getByRole("button", { name: "Pause", exact: true }).click();
		await expect(boost).toBeDisabled();
		await expect.poll(() => artworkSpeed(page)).toBe(1);
		await display.getByRole("button", { name: "Play", exact: true }).click();
		await expect(boost).toBeEnabled();
		await boost.tap();
		await display.getByRole("button", { name: "Exit theme display" }).click();
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Sunday slow jams" })
			.click();
		await page.getByTestId("show-channel-colour").click();
		await expect(
			display.getByRole("button", {
				name: "Speed up Sunset transmission animation",
			}),
		).toBeEnabled();
		await expect.poll(() => artworkSpeed(page)).toBe(1);
	});
});

test("new channels use selectable themes and host controls stay aligned without hiding the empty state", async ({
	page,
	context,
}) => {
	const fixture = await channelFixture(context);
	await page.goto("/host/advanced");
	await page.getByTestId("add-channel-button").click();
	await expect.poll(() => fixture.channels().length).toBe(3);
	const created = fixture.channels()[2];
	expect(CHANNEL_THEMES.some((theme) => theme.id === created.theme)).toBe(true);
	const cards = page.getByTestId("channel-card");
	const empty = cards.nth(1);
	for (const width of [1440, 1280, 1100, 900, 390]) {
		await page.setViewportSize({ width, height: 900 });
		const layout = await empty.evaluate((card) => {
			const find = (root: ParentNode, selector: string) => {
				const element = root.querySelector(selector);
				if (!element) throw new Error(`Missing ${selector}`);
				return element;
			};
			const inputs = find(card, '[data-testid="channel-inputs-section"]');
			const bounds = find(inputs, "span").getBoundingClientRect();
			const theme = find(
				card,
				".channel-theme-trigger",
			).getBoundingClientRect();
			const controls = [
				'[data-testid="select-inputs-button"]',
				'[data-testid="channel-name-input"]',
				'[data-testid="listeners-count"]',
				".channel-theme-trigger",
			].map((selector) => find(card, selector));
			return {
				overflow: card.scrollWidth > card.clientWidth,
				messageFits: bounds.right <= card.getBoundingClientRect().right,
				overlaps:
					bounds.left < theme.right &&
					bounds.right > theme.left &&
					bounds.top < theme.bottom &&
					bounds.bottom > theme.top,
				heights: controls.map(
					(control) => control.getBoundingClientRect().height,
				),
				rowHeight: card.getBoundingClientRect().height,
				addHeight: find(document, ".channel-host-add").getBoundingClientRect()
					.height,
			};
		});
		expect(layout.overflow, `overflow at ${width}`).toBe(false);
		expect(layout.messageFits).toBe(true);
		expect(layout.overlaps, `hidden empty state at ${width}`).toBe(false);
		expect(layout.heights).toEqual([36, 36, 36, 36]);
		expect(layout.addHeight).toBeLessThanOrEqual(layout.rowHeight);
		await capture(page, `host-alignment-${width}`);
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	await empty.getByRole("button", { name: /Theme for/ }).click();
	const picker = page.getByRole("dialog", { name: "Find your frequency." });
	await expect(picker).toHaveCSS("background-color", "rgb(18, 18, 32)");
	await expect(picker.getByRole("button", { name: "Apply theme" })).toHaveCSS(
		"background-color",
		"rgb(0, 227, 253)",
	);
	await capture(page, "app-themed-picker");
	await page.evaluate(() => {
		document.body.dataset.accent = "pink";
	});
	await expect(picker.getByRole("button", { name: "Apply theme" })).toHaveCSS(
		"background-color",
		"rgb(255, 124, 245)",
	);
});

test("full-screen themes fit phones with persistent controls and an icon-only motion toggle", async ({
	page,
	context,
}) => {
	const fixture = await channelFixture(context);
	fixture.channels()[0].theme = "jelly";
	fixture.channels()[0].name =
		"A very long late night radio channel with friends";
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto("/");
	await page.getByTestId("channel-option").first().click();
	await page.getByTestId("show-channel-colour").click();
	const display = page.getByTestId("channel-party-mode");
	const motion = display.getByRole("switch", { name: "Theme animations" });
	const exit = display.getByRole("button", { name: "Exit theme display" });
	await expect(motion).toBeChecked();
	await expect(motion).toHaveText("");
	await expect(motion.locator("svg")).toBeVisible();
	await expect(display.getByRole("link")).toHaveCount(0);
	await expect(
		display.getByRole("button", { name: /Sunday slow jams/ }),
	).toHaveCount(0);
	for (const viewport of [
		{ width: 320, height: 568 },
		{ width: 390, height: 844 },
		{ width: 844, height: 390 },
	]) {
		await exit.click();
		await page.waitForFunction(() => document.fullscreenElement === null);
		await page.setViewportSize(viewport);
		await page.getByTestId("show-channel-colour").click();
		await expect(exit).toBeInViewport();
		await expect(motion).toBeInViewport();
		await expect(
			display.getByRole("button", { name: "Resync audio" }),
		).toBeInViewport();
		await expect(
			display.getByRole("button", { name: "Pause", exact: true }),
		).toBeInViewport();
		expect(
			await display.evaluate(
				(element) =>
					element.scrollHeight <= element.clientHeight &&
					element.scrollWidth <= element.clientWidth,
			),
		).toBe(true);
		const exitBounds = await visibleBounds(exit);
		const motionBounds = await visibleBounds(motion);
		expect(motionBounds.y).toBeGreaterThanOrEqual(
			exitBounds.y + exitBounds.height,
		);
		await capture(page, `compact-theme-${viewport.width}x${viewport.height}`);
	}
	await motion.click();
	await expect(motion).not.toBeChecked();
	await expect(motion).toHaveAttribute("title", "Animations off");
	await expect(motion.locator('path[d="M4 4 28 28"]')).toBeVisible();
	await expect(display.locator(".float")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await capture(page, "compact-theme-motion-off");
});

test("desktop setting controls connected listener artwork without scrolling", async ({
	page,
	context,
}) => {
	const fixture = await channelFixture(context, false);
	fixture.channels()[0].theme = "jelly";
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/host/advanced");
	await page.getByTestId("user-settings-button").click();
	const toggle = page.getByRole("switch", { name: "Animated themes" });
	await expect(toggle).toBeEnabled();
	await expect(toggle).not.toBeChecked();
	await capture(page, "desktop-themes-off");
	const listener = await context.newPage();
	await listener.setViewportSize({ width: 390, height: 730 });
	await listener.goto("/");
	await listener.getByTestId("channel-option").first().click();
	await expect(listener.getByTestId("channel-backdrop")).toHaveCount(0);
	await capture(listener, "listener-themes-off");
	const before = await listener.getByTestId("play-pause-button").boundingBox();
	await toggle.click();
	await expect(toggle).toBeChecked();
	await expect(listener.getByTestId("channel-backdrop")).toHaveAttribute(
		"data-theme",
		"jelly",
	);
	await expect(
		listener.getByTestId("channel-backdrop").locator("[data-companion]"),
	).toHaveCount(9);
	expect(await listener.getByTestId("play-pause-button").boundingBox()).toEqual(
		before,
	);
	expect(await listener.evaluate(() => scrollY)).toBe(0);
	await capture(listener, "listener-themes-on");
	await listener.getByTestId("show-channel-colour").click();
	await expect(
		listener.getByTestId("channel-party-mode").locator("[data-companion]"),
	).toHaveCount(9);
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await expect(
		listener.getByTestId("channel-party-mode").locator(".channel-artwork"),
	).toHaveCount(0);
	await page.reload();
	await page.getByTestId("user-settings-button").click();
	await expect(toggle).not.toBeChecked();
});

test("the host picks a plain colour while animated themes are off", async ({
	page,
	context,
}) => {
	const fixture = await channelFixture(context, false);
	fixture.channels()[0].theme = "disco";
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto("/host/advanced");
	const trigger = page.getByRole("button", {
		name: /^Colour for Late night radio/,
	});
	await expect(trigger).toHaveAccessibleName(
		"Colour for Late night radio: Purple",
	);
	await trigger.click();
	const picker = page.getByRole("dialog", { name: "Channel colour" });
	await expect(picker.locator(".channel-artwork")).toHaveCount(0);
	await capture(page, "desktop-colour-picker");
	await page.setViewportSize({ width: 390, height: 844 });
	await capture(page, "phone-colour-picker");
	await picker.getByRole("button", { name: "Orange", exact: true }).click();
	await expect(picker).not.toBeVisible();
	await expect(trigger).toBeFocused();
	await expect.poll(() => fixture.channels()[0].theme).toBe("sardines");
	const listener = await context.newPage();
	await listener.goto("/");
	await listener.getByTestId("channel-option").first().click();
	await listener.getByTestId("show-channel-colour").click();
	const display = listener.getByTestId("channel-party-mode");
	await expect(display.getByText("Orange", { exact: true })).toBeVisible();
	await capture(listener, "listener-plain-colour");
});
