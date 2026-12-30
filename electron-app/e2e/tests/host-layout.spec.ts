import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/host-browser";

async function expectScreenFits(page: Page) {
	await page.evaluate(() => document.fonts.ready);
	const overflow = await page.evaluate(() => {
		const outside = [
			...document.querySelectorAll<HTMLElement>("button, a, input"),
		]
			.filter(
				(element) =>
					element.getClientRects().length > 0 &&
					!element.closest("dialog:not([open])"),
			)
			.filter((element) => {
				const rect = element.getBoundingClientRect();
				return (
					rect.bottom > innerHeight + 1 ||
					rect.right > innerWidth + 1 ||
					rect.top < 0
				);
			});
		return outside.map(
			(element) => element.getAttribute("aria-label") || element.textContent,
		);
	});
	expect(overflow).toEqual([]);
	const scrolling = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>("body *")]
			.filter(
				(element) =>
					element.clientHeight > 0 &&
					element.scrollHeight > element.clientHeight + 2,
			)
			.filter((element) =>
				["auto", "scroll", "hidden"].includes(
					getComputedStyle(element).overflowY,
				),
			)
			.map((element) => element.className),
	);
	expect(scrolling).toEqual([]);
}

for (const viewport of [
	{ width: 1280, height: 800 },
	{ width: 1000, height: 650 },
	{ width: 800, height: 600 },
	{ width: 390, height: 844 },
	{ width: 375, height: 667 },
]) {
	test(`host controls fit ${viewport.width}×${viewport.height}`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await page.route("**/api/host/p2p", (route) =>
			route.fulfill({
				json: {
					supported: true,
					host: {
						enabled: true,
						pairingCode: "layout-fixture",
						connectedPeers: 0,
					},
				},
			}),
		);
		await page.goto("/host");
		await expect(page.getByTestId("step-select-input")).toBeVisible();
		await expectScreenFits(page);
		await page.getByTestId("listen-tab-app").click();
		await expect(page.getByTestId("listen-app-qr")).toBeVisible();
		await expectScreenFits(page);
		await page.screenshot({
			animations: "disabled",
			path: `test-results/host-layout/simple-${viewport.width}-${viewport.height}.png`,
		});
		await page.getByTestId("advanced-button").click();
		await expect(page.getByTestId("channel-card")).toHaveCount(1);
		await page.getByTestId("add-channel-button").click();
		await expectScreenFits(page);
		if (viewport.width >= 768) {
			await page.getByTestId("listen-tab-app").click();
			await expect(page.getByTestId("listen-app-qr")).toBeVisible();
			await expectScreenFits(page);
		}
		await page.screenshot({
			animations: "disabled",
			path: `test-results/host-layout/advanced-${viewport.width}-${viewport.height}.png`,
		});
		await page
			.getByRole("button", { name: "Report a problem", exact: true })
			.click();
		await expect(
			page.getByRole("dialog", { name: "Report a problem" }),
		).toBeVisible();
	});
}

test("only the channel list scrolls when it fills the window", async ({
	page,
}) => {
	await page.setViewportSize({ width: 800, height: 600 });
	await page.goto("/host/advanced");
	await expect(page.getByTestId("channel-card")).toHaveCount(1);
	for (let i = 0; i < 5; i++)
		await page.getByTestId("add-channel-button").click();
	const list = page.getByTestId("channel-scroll");
	expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(
		true,
	);
	await page.getByTestId("channel-name-input").last().scrollIntoViewIfNeeded();
	await expect(page.getByTestId("add-channel-button")).toBeInViewport();
	await expect(
		page.getByRole("button", { name: "Report a problem", exact: true }),
	).toBeInViewport();
});

test("compact rows keep two inputs visible and open the remaining inputs", async ({
	page,
}) => {
	const inputs = [1, 2, 3, 4].map((index) => ({
		streamId: `input-${index}`,
		name: `Music source ${index}`,
		pid: index,
	}));
	await page.route("**/api/host/channels", (route) =>
		route.fulfill({
			json: {
				channels: [
					{
						id: "crowded",
						name: "A long channel name for a busy dance floor",
						theme: "sonar",
						inputDetails: inputs,
						listenerCount: 12,
					},
				],
			},
		}),
	);
	await page.goto("/host/advanced");
	const card = page.getByTestId("channel-card");
	await expect(card.getByTestId("remove-input-button")).toHaveCount(2);
	await expect(card.getByTestId("overflow-button")).toHaveText("+2");
	for (const width of [1280, 1000, 800, 375]) {
		await page.setViewportSize({ width, height: 667 });
		expect(await card.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
			true,
		);
	}
	await card.getByTestId("overflow-button").click();
	const dialog = page.getByRole("dialog", { name: "Manage channel inputs" });
	await expect(dialog).toBeVisible();
	for (const input of inputs)
		await expect(dialog.getByText(input.name, { exact: true })).toBeVisible();
});
