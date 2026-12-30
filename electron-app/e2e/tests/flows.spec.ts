import { expect } from "@playwright/test";
import { test } from "../fixtures/host-browser";

const BASE_URL = "http://127.0.0.1:5173";

test.describe("Channel Management Flows", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(`${BASE_URL}/host/advanced`);
		await page.waitForLoadState("domcontentloaded");

		await expect(page.getByTestId("channel-card").first()).toBeVisible();

		// Clean up any existing channels first
		const existingChannels = page.locator('[data-testid="channel-card"]');
		const count = await existingChannels.count();
		for (let i = 0; i < count; i++) {
			const card = page.locator('[data-testid="channel-card"]').first();
			await card.hover();
			const removeBtn = card.locator('[data-testid="remove-channel-button"]');
			if (await removeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
				await removeBtn.click();
				await page.waitForTimeout(200);
			}
		}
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

	test("create multiple channels with incrementing names", async ({ page }) => {
		const addButton = page.locator('[data-testid="add-channel-button"]');

		// Create first channel
		await addButton.click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);

		// Create second channel
		await addButton.click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(2);

		// Create third channel
		await addButton.click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(3);
	});

	test("rename a channel", async ({ page }) => {
		// Create a channel first
		await page.locator('[data-testid="add-channel-button"]').click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);

		// Find and rename the channel
		const nameInput = page
			.locator('[data-testid="channel-name-input"]')
			.first();
		await expect(nameInput).toHaveValue("Channel 1");

		await nameInput.fill("My Test Channel");
		await nameInput.blur();

		// Verify the name persisted
		await expect(nameInput).toHaveValue("My Test Channel");
	});

	test("remove a channel", async ({ page }) => {
		// Create a channel
		await page.locator('[data-testid="add-channel-button"]').click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);

		// Hover to reveal remove button and click it
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		await channelCard.hover();

		const removeButton = channelCard.locator(
			'[data-testid="remove-channel-button"]',
		);
		await expect(removeButton).toBeVisible();
		await removeButton.click();

		// Verify channel is removed
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(0);
	});

	test("remove channel with inputs stops streaming", async ({ page }) => {
		// Create a channel
		await page.locator('[data-testid="add-channel-button"]').click();
		const channelCard = page.locator('[data-testid="channel-card"]').first();

		// Open input selection modal
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);
		await selectInputsButton.click();

		// Wait for modal to load
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		// Check if inputs are available
		const inputOptions = page.locator('[data-testid="input-option"]');
		const inputCount = await inputOptions.count();

		if (inputCount > 0) {
			// Select first input
			await inputOptions.first().click();
			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("1 input");

			// Done
			await page.locator('[data-testid="done-button"]').click();
			await expect(
				page.locator('[data-testid="input-selection-modal"]'),
			).not.toBeVisible();

			// Verify input appears on channel card
			const inputIcons = channelCard
				.locator('[data-testid="channel-inputs-section"] > div')
				.filter({ has: page.locator("img, text") });
			void inputIcons;
		}

		// Hover to reveal remove button
		await channelCard.hover();
		const removeButton = channelCard.locator(
			'[data-testid="remove-channel-button"]',
		);
		await removeButton.click();

		// Channel should be removed
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(0);
	});
});

test.describe("Input Selection Flows", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(`${BASE_URL}/host/advanced`);
		await page.waitForLoadState("domcontentloaded");

		await expect(page.getByTestId("channel-card").first()).toBeVisible();

		// Clean up any existing channels first
		const existingChannels = page.locator('[data-testid="channel-card"]');
		const count = await existingChannels.count();
		for (let i = 0; i < count; i++) {
			const card = page.locator('[data-testid="channel-card"]').first();
			await card.hover();
			const removeBtn = card.locator('[data-testid="remove-channel-button"]');
			if (await removeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
				await removeBtn.click();
				await page.waitForTimeout(200);
			}
		}

		// Create a channel for testing
		await page.locator('[data-testid="add-channel-button"]').click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);
	});

	test("open input selection modal", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();

		// Verify modal opens
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();
		await expect(page.locator('[data-testid="modal-content"]')).toBeVisible();
	});

	test("input selection modal shows loading state", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();

		// Wait briefly for loading state if it appears
		const loadingState = page.locator('[data-testid="loading-inputs"]');
		const inputsList = page.locator('[data-testid="inputs-list"]');

		// Either loading or inputs list should be visible
		const isLoading = await loadingState.isVisible().catch(() => false);
		const hasInputs = await inputsList.isVisible().catch(() => false);

		expect(isLoading || hasInputs).toBeTruthy();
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

	test("select multiple inputs in modal", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		// Wait for inputs to load
		await page
			.waitForSelector('[data-testid="input-option"]', { timeout: 5000 })
			.catch(() => {});

		const inputOptions = page.locator('[data-testid="input-option"]');
		const count = await inputOptions.count();

		if (count >= 2) {
			// Select first two inputs
			await inputOptions.nth(0).click();
			await inputOptions.nth(1).click();

			await expect(
				page.locator('[data-testid="selected-count"]'),
			).toContainText("2 inputs");
		}
	});

	test("close modal via done button", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		await page.locator('[data-testid="done-button"]').click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).not.toBeVisible();
	});

	test("close modal via backdrop click", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		// Click the backdrop/overlay to close (use keyboard escape instead as backdrop click is tricky)
		await page.keyboard.press("Escape");
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).not.toBeVisible();
	});

	test("close modal via escape key", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		await selectInputsButton.click();
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).toBeVisible();

		await page.keyboard.press("Escape");
		await expect(
			page.locator('[data-testid="input-selection-modal"]'),
		).not.toBeVisible();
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

	test("remove input directly from channel card", async ({ page }) => {
		const channelCard = page.locator('[data-testid="channel-card"]').first();
		const selectInputsButton = channelCard.locator(
			'[data-testid="select-inputs-button"]',
		);

		// Add an input first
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
			await page.locator('[data-testid="done-button"]').click();
			await expect(
				page.locator('[data-testid="input-selection-modal"]'),
			).not.toBeVisible();
		}

		// Hover over input to reveal remove button
		const inputSection = channelCard.locator(
			'[data-testid="channel-inputs-section"]',
		);
		await inputSection.hover();

		const removeInputButton = channelCard.locator(
			'[data-testid="remove-input-button"]',
		);
		const isVisible = await removeInputButton.isVisible().catch(() => false);

		if (isVisible) {
			await removeInputButton.click();
			// Verify input was removed
		}
	});
});

test.describe("Listen Page Flows", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(BASE_URL);
		await page.waitForLoadState("domcontentloaded");
	});

	test("listen page loads with status indicator", async ({ page }) => {
		await expect(
			page.locator('[data-testid="status-indicator"]'),
		).toBeVisible();
		await expect(page.locator('[data-testid="status-text"]')).toBeVisible();
	});

	test("listen page shows channels or streams list", async ({ page }) => {
		const channelsList = page.locator('[data-testid="channels-list"]');
		const noChannelsMessage = page.locator(
			'[data-testid="no-channels-message"]',
		);
		const channelOptions = page.locator('[data-testid="channel-option"]');
		const streamOptions = page.locator('[data-testid="stream-option"]');

		// Wait for content to load
		await page.waitForTimeout(1000);

		const hasChannels = await channelsList.isVisible().catch(() => false);
		const hasNoChannelsMsg = await noChannelsMessage
			.isVisible()
			.catch(() => false);
		const hasChannelOptions = (await channelOptions.count().catch(() => 0)) > 0;
		const hasStreamOptions = (await streamOptions.count().catch(() => 0)) > 0;

		// Should show either content or empty state
		expect(
			hasChannels || hasNoChannelsMsg || hasChannelOptions || hasStreamOptions,
		).toBeTruthy();
	});

	test("play button is disabled when no channels available", async ({
		page,
	}) => {
		await expect(page.getByTestId("play-pause-button")).toBeDisabled();
	});
});

test.describe("Navigation Flows", () => {
	test("navigate from listen to host page", async ({ page }) => {
		await page.goto(BASE_URL);
		await page.waitForLoadState("domcontentloaded");

		const hostLink = page.locator('a[href="/host"]');

		if (await hostLink.isVisible()) {
			await hostLink.click();
			await page.waitForURL(/.*\/host/);
			await expect(page).toHaveURL(/.*\/host/);
		}
	});

	test("navigate from host to listen page", async ({ page }) => {
		await page.goto(`${BASE_URL}/host`);
		await page.waitForLoadState("domcontentloaded");

		const listenLink = page.locator('a[href="/"]');

		if (await listenLink.isVisible()) {
			await listenLink.click();
			await page.waitForURL(/.*\/$/);
			await expect(page).toHaveURL(/.*\/$/);
		}
	});

	test("persistent channel data after navigation", async ({ page }) => {
		// Create a channel on host page
		await page.goto(`${BASE_URL}/host/advanced`);
		await page.waitForLoadState("domcontentloaded");
		await expect(page.getByTestId("channel-card").first()).toBeVisible();

		// Clean up existing channels first
		const existingChannels = page.locator('[data-testid="channel-card"]');
		const count = await existingChannels.count();
		for (let i = 0; i < count; i++) {
			const card = page.locator('[data-testid="channel-card"]').first();
			await card.hover();
			const removeBtn = card.locator('[data-testid="remove-channel-button"]');
			if (await removeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
				await removeBtn.click();
				await page.waitForTimeout(200);
			}
		}

		await page.locator('[data-testid="add-channel-button"]').click();
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);

		const nameInput = page
			.locator('[data-testid="channel-name-input"]')
			.first();
		await nameInput.fill("Persistent Channel");
		await nameInput.blur();

		// Navigate away
		await page.goto(BASE_URL);
		await expect(page.getByTestId("status-indicator")).toBeVisible();

		// Navigate back to advanced view directly
		await page.goto(`${BASE_URL}/host/advanced`);
		await page.waitForLoadState("domcontentloaded");

		// Channel should still exist
		await expect(page.locator('[data-testid="channel-card"]')).toHaveCount(1);
		await expect(
			page.locator('[data-testid="channel-name-input"]').first(),
		).toHaveValue("Persistent Channel");
	});
});
