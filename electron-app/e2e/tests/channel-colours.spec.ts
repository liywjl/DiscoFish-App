import { expect, test, type WebSocketRoute } from "@playwright/test";
import { routeListenerSocket } from "../fixtures/listener-socket";

test("listener theme display follows selection outside the display and live theme changes", async ({
	page,
}) => {
	let socket!: WebSocketRoute;
	const channels = [
		{
			id: "red",
			name: "Red room",
			color: "#ef4444",
			theme: "jelly",
			inputs: [],
			streamIds: [],
			listenerCount: 0,
		},
		{
			id: "blue",
			name: "Blue room",
			color: "#3b82f6",
			theme: "reef",
			inputs: [],
			streamIds: [],
			listenerCount: 0,
		},
	];
	const broadcast = () =>
		socket.send(JSON.stringify({ type: "channels", channels }));
	await routeListenerSocket(page, (route) => {
		socket = route;
		route.send(
			JSON.stringify({ type: "listener_settings", animatedThemes: true }),
		);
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
		.filter({ hasText: "Red room" })
		.click();
	await page.getByTestId("show-channel-colour").click();
	const display = page.getByRole("dialog", { name: "Channel theme display" });
	await expect(display).toHaveCSS("background-color", "rgb(21, 11, 44)");
	await display.getByRole("button", { name: "Exit theme display" }).click();
	await page
		.getByTestId("channel-option")
		.filter({ hasText: "Blue room" })
		.click();
	await page.getByTestId("show-channel-colour").click();
	await expect(display).toHaveCSS("background-color", "rgb(11, 18, 51)");
	channels[1].theme = "sonar";
	broadcast();
	await expect(display).toHaveCSS("background-color", "rgb(6, 28, 32)");
	await expect(display.getByRole("heading")).toHaveText("Blue room");
	await display.getByRole("button", { name: "Pause", exact: true }).click();
	await expect(
		display.getByRole("button", { name: "Play", exact: true }),
	).toBeVisible();
	await display.getByRole("button", { name: "Exit theme display" }).click();
	await expect(display).not.toBeVisible();
	await expect(page.getByTestId("show-channel-colour")).toBeFocused();
});
