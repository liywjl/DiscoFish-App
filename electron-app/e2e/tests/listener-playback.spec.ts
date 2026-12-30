import { expect, test } from "@playwright/test";
import {
	channel,
	channelOption,
	confirmSubscription,
	openListener,
} from "../fixtures/listener-channels";

const mainFloor = channel("main-floor", "Main floor");
const discoClassics = channel("disco-classics", "Disco classics");

test.beforeEach(async ({ page }) => {
	await openListener(page, [mainFloor, discoClassics], confirmSubscription);
});

test("plays a channel as soon as a guest picks it", async ({ page }) => {
	await channelOption(page, "Main floor").click();

	await expect(channelOption(page, "Main floor")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Pause",
	);
});

test("pauses and plays again", async ({ page }) => {
	const playButton = page.getByTestId("play-pause-button");
	await channelOption(page, "Main floor").click();
	await expect(playButton).toHaveAccessibleName("Pause");

	await playButton.click();
	await expect(playButton).toHaveAccessibleName("Play");

	await playButton.click();
	await expect(playButton).toHaveAccessibleName("Pause");
});

test("keeps playing when a guest switches channel", async ({ page }) => {
	await channelOption(page, "Main floor").click();
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Pause",
	);

	await channelOption(page, "Disco classics").click();

	await expect(channelOption(page, "Disco classics")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(channelOption(page, "Main floor")).toHaveAttribute(
		"aria-pressed",
		"false",
	);
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Pause",
	);
});
