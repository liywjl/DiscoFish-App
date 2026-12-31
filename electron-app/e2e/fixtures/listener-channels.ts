import type { Page, WebSocketRoute } from "@playwright/test";
import { routeListenerSocket } from "./listener-socket";

type Channel = ReturnType<typeof channel>;
type SubscribeReply = (route: WebSocketRoute, channelId: string) => void;

export const channel = (id: string, name: string) => ({
	id,
	name,
	inputs: [],
	streamIds: [],
	listenerCount: 0,
});

export function channelsMessage(channels: Channel[]) {
	return JSON.stringify({ type: "channels", channels });
}

export const confirmSubscription: SubscribeReply = (route, channelId) =>
	route.send(
		JSON.stringify({
			type: "subscribed",
			channelId,
			channelName: channelId,
			codec: "pcm",
		}),
	);

export async function openListener(
	page: Page,
	channels: Channel[],
	reply: SubscribeReply,
) {
	let socket!: WebSocketRoute;
	await routeListenerSocket(page, (route) => {
		socket = route;
		route.send(channelsMessage(channels));
		route.onMessage((message) => {
			const request = JSON.parse(String(message));
			if (request.type === "subscribe") reply(route, request.channelId);
		});
	});
	await page.goto("/");
	return () => socket;
}

export function channelOption(page: Page, name: string) {
	return page.getByTestId("channel-option").filter({ hasText: name });
}
