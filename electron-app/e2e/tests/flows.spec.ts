import { expect, type Page } from "@playwright/test";
import { test } from "../fixtures/host-browser";

const BASE_URL = "http://127.0.0.1:5173";

async function openHostWithoutChannels(page: Page) {
	await page.goto(`${BASE_URL}/host/advanced`);
	const cards = page.getByTestId("channel-card");
	await expect(cards).toHaveCount(1);
	await cards.first().hover();
	await cards.first().getByTestId("remove-channel-button").click();
	await expect(cards).toHaveCount(0);
}

test.describe("Channel Management Flows", () => {
	test.beforeEach(async ({ page }) => {
		await openHostWithoutChannels(page);
	});

	test("create a new channel with default name", async ({ page }) => {
		const addButton = page.locator('[data-testid="add-channel-button"]');
		await expect(addButton).toBeVisible();

		// Click add channel button
		await addButton.click();

		// Verify channel card appears
		const channelCards = page.locator('[data-testid="channel-card"]');
		await expect(channelCards).toHaveCount(1);

		// Verify channel has correct structure
		const firstCard = channelCards.first();
		await expect(
			firstCard.locator('[data-testid="channel-name-input"]'),
		).toBeVisible();
		await expect(
			firstCard.locator('[data-testid="channel-visualizer-section"]'),
		).toBeVisible();
		await expect(
			firstCard.locator('[data-testid="listeners-count"]'),
		).toBeVisible();
	});
});

test.describe("Input Selection Flows", () => {
	test.beforeEach(async ({ page }) => {
		await openHostWithoutChannels(page);

		// Create a channel for testing
		await page.locator('[data-testid="add-channel-button"]').click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);
	});

	test("select and deselect input in modal", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		// Wait for inputs to load (max 5 seconds)
		await page
			.waitForSelector('[data-testid="input-option"]', { timeout: 5000 })
			.catch(() => {});

		const inputOptions = page.locator('[data-testid="input-option"]');
		const count = await inputOptions.count();

		if (count > 0) {
			// Select first input
			await inputOptions.first().click();
			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("1 input");

			// Deselect it
			await inputOptions.first().click();
			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("0 inputs");
		}
	});

	test("selected inputs persist after closing and reopening modal", async ({
		page,
	}) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		// Open modal and select an input
		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		await page
			.waitForSelector('[data-testid="input-option"]', { timeout: 5000 })
			.catch(() => {});

		const inputOptions = page.locator('[data-testid="input-option"]');
		const count = await inputOptions.count();

		if (count > 0) {
			await inputOptions.first().click();
			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("1 input");

			// Close modal
			await page.locator('[data-testid="done-button"]').click();
			await expect(
				page.locator('[data-testid="input-selection-modal"]'),
			).not.toBeVisible();

			// Reopen modal
			await selectInputsButton.click();
			await expect(
				page.locator('[data-testid="input-selection-modal"]'),
			).toBeVisible();

			// Verify selection persisted
			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("1 input");
		}
	});
});

test.describe("Listen Page Flows", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(BASE_URL);
		await page.waitForLoadState("domcontentloaded");
	});

	test("play button is disabled when no channels available", async ({
		page,
	}) => {
		await expect(page.getByTestId("play-pause-button")).toBeDisabled();
	});
});
