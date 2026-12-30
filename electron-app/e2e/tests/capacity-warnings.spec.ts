import { expect, test } from "@playwright/test";
import { FakeHostChannels } from "../fixtures/fake-host-channels";
import { routeListenerSocket } from "../fixtures/listener-socket";

test("large setups remain editable and warnings fit desktop and phone layouts", async ({
	page,
}, testInfo) => {
	const channels = new FakeHostChannels();
	await page.route("**/api/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		let json: unknown = channels.handle(path, route.request()) ?? {};
		if (path === "/api/host/windows")
			json = { windows: [], helperConnected: true };
		else if (path === "/api/host/permissions")
			json = { supported: false, recording: "granted" };
		else if (path === "/api/host/info")
			json = { ip: "192.168.1.42", devUiPort: 5173, prodUiPort: 3456 };
		await route.fulfill({ json });
	});
	await routeListenerSocket(page);
	await page.goto("/host/advanced");
	await expect(page.getByTestId("channel-card")).toHaveCount(1);
	for (let index = 0; index < 6; index++)
		await page.getByTestId("add-channel-button").click();
	await expect(page.getByTestId("channel-card")).toHaveCount(7);
	await expect(page.getByText("Larger setup", { exact: true })).toBeVisible();
	await expect(page.getByTestId("add-channel-button")).toBeEnabled();
	await page.reload();
	await expect(page.getByTestId("channel-card")).toHaveCount(7);
	for (let index = 0; index < 6; index++)
		await page.getByTestId("add-channel-button").click();
	await expect(page.getByTestId("channel-card")).toHaveCount(13);
	await expect(
		page.getByText("Very large setup", { exact: true }),
	).toBeVisible();
	for (const [width, height, name] of [
		[1280, 900, "desktop"],
		[390, 844, "phone"],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.mouse.move(0, 0);
		await expect(page.locator('[role="tooltip"]:visible')).toHaveCount(0);
		await expect(page.getByTestId("capacity-notice")).toBeInViewport();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		await page.screenshot({
			path: testInfo.outputPath(`capacity-${name}.png`),
		});
	}
	await page.getByRole("button", { name: "Hide setup warning" }).click();
	await expect(page.getByTestId("capacity-notice")).toHaveCount(0);
	await page.screenshot({
		path: testInfo.outputPath("capacity-collapsed-phone.png"),
	});
	await page.getByRole("button", { name: "Show setup warning" }).click();
	await expect(page.getByTestId("capacity-notice")).toBeVisible();
	channels.keepOnly(1);
	channels.listenerCount = 601;
	await page.goto("/host");
	await expect(page.getByText("Larger setup", { exact: true })).toBeVisible();
	channels.listenerCount = 901;
	await expect(
		page.getByText("Very large setup", { exact: true }),
	).toBeVisible();
	channels.listenerCount = 0;
	await expect(page.getByTestId("capacity-notice")).toHaveCount(0);
});
