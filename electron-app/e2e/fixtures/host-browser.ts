import { test as base } from "@playwright/test";
import { FakeHostChannels } from "./fake-host-channels";
import { routeListenerSocket } from "./listener-socket";

// Browser host UI tests use a fixture; packaged smoke verifies real preload authority.
export const test = base.extend<{ hostFixture: undefined }>({
	hostFixture: [
		async ({ page }, use) => {
			const channels = new FakeHostChannels();
			const windows = [
				{ windowID: 11, ownerPID: 101, ownerAppName: "Music", title: "Deck A" },
				{ windowID: 22, ownerPID: 202, ownerAppName: "Music", title: "Deck B" },
			];
			await page.route("**/api/host/**", async (route) => {
				const path = new URL(route.request().url()).pathname;
				let json: unknown = channels.handle(path, route.request()) ?? {};
				switch (path) {
					case "/api/host/windows":
						json = { windows, helperConnected: true };
						break;
					case "/api/host/permissions":
						json = { supported: false, recording: "granted" };
						break;
					case "/api/host/info":
						json = { ip: "192.168.1.42", devUiPort: 5173, prodUiPort: 3456 };
						break;
					case "/api/host/p2p":
						json = { supported: false, host: { enabled: false } };
						break;
					case "/api/host/audio-devices":
						json = { devices: [] };
						break;
				}
				await route.fulfill({ json });
			});
			await routeListenerSocket(page, (route) => {
				route.send(
					JSON.stringify({ type: "streams", streams: [], channels: [] }),
				);
			});
			await use(undefined);
		},
		{ auto: true },
	],
});
