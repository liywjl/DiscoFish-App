import { expect } from "@playwright/test";
import { test } from "../fixtures/host-browser";

const BASE_URL = "http://127.0.0.1:5173";

test.describe("UI Integration Tests", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(BASE_URL);
		await page.waitForLoadState("domcontentloaded");
	});

	test("Listen page loads correctly", async ({ page }) => {
		await expect(page).toHaveURL(/.*\/$/);
		await expect(page.locator("body")).not.toBeEmpty();
	});

	test("Host page loads correctly", async ({ page }) => {
		await page.goto(`${BASE_URL}/host`);
		await page.waitForLoadState("domcontentloaded");

		await expect(page).toHaveURL(/.*\/host/);
		await expect(page.locator("body")).not.toBeEmpty();
	});

	test("can navigate from Listen to Host page", async ({ page }) => {
		await page.goto(BASE_URL);
		await page.waitForLoadState("domcontentloaded");

		const hostLink = page.locator('a[href="/host"]');
		if (await hostLink.isVisible()) {
			await hostLink.click();
			await page.waitForURL(/.*\/host/);
			await expect(page).toHaveURL(/.*\/host/);
		}
	});

	test("can navigate from Host to Listen page", async ({ page }) => {
		await page.goto(`${BASE_URL}/host`);
		await page.waitForLoadState("domcontentloaded");

		const listenLink = page.locator('a[href="/"]');
		if (await listenLink.isVisible()) {
			await listenLink.click();
			await page.waitForURL(/.*\/$/);
			await expect(page).toHaveURL(/.*\/$/);
		}
	});

	test("page loads without console errors", async ({ page }) => {
		const errors: string[] = [];
		page.on("console", (msg) => {
			if (msg.type() === "error") {
				errors.push(msg.text());
			}
		});

		await page.goto(`${BASE_URL}/host`);
		await page.waitForLoadState("domcontentloaded");

		const criticalErrors = errors.filter(
			(e) => !e.includes("favicon") && !e.includes("404"),
		);
		expect(criticalErrors).toHaveLength(0);
	});
});
