import { expect, test } from "@playwright/test";

test("update download stays available across host views", async ({
	page,
}, testInfo) => {
	await page.addInitScript(() => {
		Object.assign(window, {
			audioStreamer: {
				version: 1,
				checkForUpdates: async () => ({
					version: "1.0.0",
					supported: true,
					lastUpdateCheckAt: Date.now(),
					error: null,
					update: {
						latestVersion: "1.1.0",
						downloadUrl: "https://discofishapp.com/download",
						releaseNotes: null,
					},
				}),
				openUpdateDownload: async () => {
					const count = Number(document.documentElement.dataset.downloads ?? 0);
					document.documentElement.dataset.downloads = String(count + 1);
				},
			},
		});
	});
	await page.route("**/api/host/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		let json: object = {};
		if (path.endsWith("/permissions"))
			json = { supported: false, recording: "not-required" };
		else if (path.endsWith("/channels"))
			json = {
				channels: [
					{ id: "one", name: "Channel 1", inputDetails: [], listenerCount: 0 },
				],
			};
		else if (path.endsWith("/windows"))
			json = { windows: [], helperConnected: true };
		else if (path.endsWith("/info"))
			json = {
				ip: "192.168.1.2",
				apiPort: 3456,
				devUiPort: 5173,
				prodUiPort: 3456,
			};
		await route.fulfill({ json });
	});
	await page.goto("/host");
	const update = page.getByRole("button", {
		name: "Update available",
		exact: true,
	});
	await expect(update).toBeVisible();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(page.locator("html")).not.toHaveAttribute("data-downloads");
	await page.screenshot({ path: testInfo.outputPath("update-simple.png") });
	await update.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator("html")).toHaveAttribute("data-downloads", "1");
	await page.getByTestId("advanced-button").click();
	await expect(
		page.locator("aside").getByRole("button", { name: "Update available" }),
	).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("update-sidebar.png") });
	await update.click();
	await expect(page.locator("html")).toHaveAttribute("data-downloads", "2");
	await expect(update).toBeVisible();
});
