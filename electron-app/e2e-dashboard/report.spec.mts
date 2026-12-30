import { expect, test } from "@playwright/test";
import { dashboardFixture } from "../../scripts/verification/dashboard-fixture.mjs";
import { renderReport } from "../../scripts/verification/report.mjs";

test("shows issues together and drills into scenario and browser evidence", async ({
	page,
}) => {
	await page.setContent(renderReport(dashboardFixture()));
	await expect(page.locator(".fixture-banner")).toBeVisible();
	await expect(page.locator(".finding")).toHaveCount(3);
	await expect(page.locator(".scenario-detail:visible")).toContainText("94");
	await page
		.getByRole("button", { name: "Steady delivery", exact: true })
		.click();
	await expect(page.locator(".scenario-detail:visible")).toContainText("21");
	await page.getByRole("button", { name: "Failures", exact: true }).click();
	await expect(page.locator(".finding:visible")).toHaveCount(2);
	await page.getByRole("button", { name: "Coverage", exact: true }).click();
	await expect(page.locator(".finding:visible")).toHaveCount(1);
	await page.getByRole("button", { name: "All", exact: true }).click();
	await page
		.getByRole("button", { name: "Slow readers & reconnects", exact: true })
		.click();
	await expect(page.locator(".scenario-detail:visible")).toContainText("94");
	await page.locator('.case-button[data-case="1"]').click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toContainText("No scheduled audio buffer");
	await expect(dialog).toContainText("transport.closed");
	await expect(dialog.locator(".case-evidence:visible")).toHaveCount(1);
	await page.keyboard.press("Escape");
	await expect(dialog).not.toBeVisible();
	await expect(page.locator('.case-button[data-case="1"]')).toBeFocused();
	await page.getByRole("searchbox").fill("does not exist");
	await expect(page.getByText("No checks match your search.")).toBeVisible();
	await page.getByRole("searchbox").fill("capacity");
	await expect(page.locator("[data-check]:visible")).toHaveCount(3);
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth,
	);
	expect(overflow).toBe(false);
});

test("healthy and incomplete runs do not fabricate measurements or failure evidence", async ({
	page,
}) => {
	const report = dashboardFixture();
	report.checks = [
		{
			name: "style",
			status: "passed",
			scope: "fixture",
			command: ["pnpm", "check:style"],
		},
	];
	report.status = "passed";
	await page.setContent(renderReport(report));
	await expect(
		page.getByText("No failures recorded", { exact: true }),
	).toBeVisible();
	await expect(page.getByText("Load evidence not collected")).toBeVisible();
	await page.getByRole("button", { name: "Failures", exact: true }).click();
	await expect(page.getByText("No findings in this category.")).toBeVisible();
	await expect(
		page.getByText("No failures recorded", { exact: true }),
	).not.toBeVisible();
});
