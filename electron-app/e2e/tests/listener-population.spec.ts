import { expect, test, type WebSocketRoute } from "@playwright/test";
import { routeListenerSocket } from "../fixtures/listener-socket";

for (const viewport of [
	{ width: 320, height: 480 },
	{ width: 390, height: 730 },
]) {
	test(`live listener themes preserve layout at ${viewport.width}×${viewport.height}`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		let socket!: WebSocketRoute;
		const channels = [
			{
				id: "purple",
				name: "Late night radio",
				color: "#a855f7",
				theme: "jelly",
				inputs: [
					"A long source name that must leave room for the listener count",
				],
				streamIds: [],
				listenerCount: 2,
			},
			{
				id: "green",
				name: "Sub bass",
				color: "#22c55e",
				theme: "sonar",
				inputs: [],
				streamIds: [],
				listenerCount: 4,
			},
			{
				id: "pink",
				name: "Crab rave",
				color: "#ec4899",
				theme: "crab",
				inputs: [],
				streamIds: [],
				listenerCount: 500,
			},
		];
		const broadcast = () =>
			socket.send(JSON.stringify({ type: "channels", channels }));
		await routeListenerSocket(page, (route) => {
			socket = route;
			broadcast();
			route.onMessage((message) => {
				const request = JSON.parse(String(message));
				if (request.type === "subscribe") {
					route.send(
						JSON.stringify({
							type: "subscribed",
							channelId: request.channelId,
							channelName: request.channelId,
							codec: "pcm",
						}),
					);
				}
			});
		});
		await page.goto("/");
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Late night radio" })
			.click();
		const backdrop = page.getByTestId("channel-backdrop");
		await expect(backdrop).toHaveCount(0);
		const setThemes = (animatedThemes: boolean) =>
			socket.send(
				JSON.stringify({ type: "listener_settings", animatedThemes }),
			);
		setThemes(true);
		await expect(backdrop).toHaveAttribute("data-theme", "jelly");
		await expect(backdrop.locator("[data-companion]")).toHaveCount(1);
		await expect(page.getByTestId("sync-status")).toBeVisible();

		const measure = () =>
			page.evaluate(() => {
				const list = document.querySelector(
					'[data-testid="channels-list"]',
				)?.parentElement;
				const playButton = document.querySelector(
					'[data-testid="play-pause-button"]',
				);
				if (!list || !playButton)
					throw new Error("Listener channel list is not rendered");
				return {
					scrollY,
					width: document.documentElement.scrollWidth,
					height: document.documentElement.scrollHeight,
					listScrollTop: list.scrollTop,
					listScrollHeight: list.scrollHeight,
					playButton: playButton.getBoundingClientRect().toJSON(),
				};
			});
		const before = await measure();
		channels[0].listenerCount = 500;
		broadcast();
		await expect(page.getByTestId("channel-option").first()).toContainText(
			"500 listeners",
		);
		await expect(backdrop.locator("[data-companion]")).toHaveCount(9);
		expect(await measure()).toEqual(before);
		setThemes(false);
		await expect(backdrop).toHaveCount(0);
		expect(await measure()).toEqual(before);
		setThemes(true);
		await expect(backdrop).toHaveCount(1);
		const counter = page.getByTestId("channel-listener-count").first();
		const fits = await counter.evaluate((element) => {
			const bounds = element.getBoundingClientRect();
			const row = element.parentElement?.getBoundingClientRect();
			if (!row) throw new Error("Listener count has no row");
			return bounds.left >= row.left && bounds.right <= row.right;
		});
		expect(fits).toBe(true);
		expect(before.width).toBe(viewport.width);
		expect(before.height).toBe(viewport.height);

		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Sub bass" })
			.click();
		await expect(backdrop).toHaveAttribute("data-theme", "sonar");
		await expect(backdrop.locator("[data-companion]")).toHaveCount(3);
		await page.getByTestId("play-pause-button").click();
		await expect(backdrop.locator(".audience-drift").first()).toHaveCSS(
			"animation-play-state",
			"paused",
		);
		await page
			.getByTestId("channel-option")
			.filter({ hasText: "Crab rave" })
			.click();
		await expect(backdrop).toHaveAttribute("data-theme", "crab");
		await expect(backdrop.locator("[data-companion]")).toHaveCount(9);
		await page.emulateMedia({ reducedMotion: "reduce" });
		await expect(backdrop.locator(".audience-drift").first()).toHaveCSS(
			"animation-name",
			"none",
		);
	});
}
