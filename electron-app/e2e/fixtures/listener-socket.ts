import type { BrowserContext, Page, WebSocketRoute } from "@playwright/test";

type SocketTarget = Page | BrowserContext;
type ListenerSocketHandler = (route: WebSocketRoute) => void | Promise<void>;

export function keepListenerSocketOnPage() {
	Object.assign(window, {
		discofishTestHooks: { mainThreadListenerStream: true },
	});
}

export async function routeListenerSocket(
	target: SocketTarget,
	handler: ListenerSocketHandler = () => undefined,
) {
	await target.addInitScript(keepListenerSocketOnPage);
	await target.routeWebSocket("**/api/stream-ws", handler);
}
