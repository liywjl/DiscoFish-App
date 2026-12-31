import { expect } from "@playwright/test";
import { test } from "../fixtures/host-browser";

test("host page loads without console errors", async ({ page }) => {
	const errors: string[] = [];
	page.on("console", (msg) => {
		if (msg.type() === "error") {
			errors.push(msg.text());
		}
	});

	await page.goto("/host");
	await page.waitForLoadState("domcontentloaded");

	const criticalErrors = errors.filter(
		(e) => !e.includes("favicon") && !e.includes("404"),
	);
	expect(criticalErrors).toHaveLength(0);
});
