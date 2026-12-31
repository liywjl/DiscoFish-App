import { expect, test } from "@playwright/test";
import {
	channel,
	channelOption,
	channelsMessage,
	confirmSubscription,
	openListener,
} from "../fixtures/listener-channels";

const red = channel("red", "Red room");
const green = channel("green", "Green room");

function serverError(code: string, channelId: string) {
	return JSON.stringify({
		type: "server_error",
		code,
		message: "From host",
		channelId,
	});
}

test("stops playback and explains when the host removes the playing channel", async ({
	page,
}) => {
	const socket = await openListener(page, [red, green], confirmSubscription);
	await channelOption(page, "Red room").click();
	await expect(channelOption(page, "Red room")).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Pause",
	);

	socket().send(serverError("channel_removed", "red"));
	socket().send(channelsMessage([green]));

	await expect(page.getByRole("alert")).toContainText(
		"The host removed this channel.",
	);
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Play",
	);
	await expect(channelOption(page, "Red room")).toHaveCount(0);
	await expect(channelOption(page, "Green room")).toHaveAttribute(
		"aria-pressed",
		"false",
	);

	await channelOption(page, "Green room").click();
	await expect(page.getByRole("alert")).toHaveCount(0);
});

test("keeps the listener on the channel list when a channel is unavailable", async ({
	page,
}) => {
	await openListener(page, [red, green], (route, channelId) =>
		route.send(serverError("subscription_unavailable", channelId)),
	);
	await channelOption(page, "Green room").click();

	await expect(page.getByRole("alert")).toContainText(
		"That channel is no longer available.",
	);
	await expect(page.getByTestId("channels-list")).toBeVisible();
	await expect(page.getByTestId("play-pause-button")).toHaveAccessibleName(
		"Play",
	);
	await expect(channelOption(page, "Green room")).toHaveAttribute(
		"aria-pressed",
		"false",
	);
});
