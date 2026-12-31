import { test as base } from "@playwright/test";
import { FakeHostChannels } from "./fake-host-channels";
import { routeListenerSocket } from "./listener-socket";

export const hostResponses: Record<string, unknown> = {
	"/api/host/apps": {
		apps: [
			{ id: 11, appPid: 101, appName: "Music", title: "Deck A" },
			{ id: 22, appPid: 202, appName: "Music", title: "Deck B" },
		],
	},
	"/api/host/permissions": { supported: false, recording: "granted" },
	"/api/host/info": { ip: "192.168.1.42", devUiPort: 5173, prodUiPort: 3456 },
	"/api/host/p2p": { supported: false, host: { enabled: false } },
	"/api/host/audio-devices": { devices: [] },
};

// Browser host UI tests use a fixture; packaged smoke verifies real preload authority.
export const test = base.extend<{ hostFixture: undefined }>({
	hostFixture: [
		async ({ page }, use) => {
			const channels = new FakeHostChannels();
			await page.route("**/api/host/**", async (route) => {
				const path = new URL(route.request().url()).pathname;
				const channelResponse = channels.handle(path, route.request()) ?? {};
				await route.fulfill({ json: hostResponses[path] ?? channelResponse });
			});
			await routeListenerSocket(page, (route) => {
				route.send(JSON.stringify({ type: "channels", channels: [] }));
			});
			await use(undefined);
		},
		{ auto: true },
	],
});
