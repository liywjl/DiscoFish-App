import { expect, test } from "@playwright/test";
import { FakeHostChannels } from "../fixtures/fake-host-channels";

test("recording setup guides denial and recovery in both host views", async ({
	page,
}, testInfo) => {
	let recording = "missing";
	let requests = 0;
	let sourceReads = 0;
	let finishRequest: (() => void) | undefined;
	const channels = new FakeHostChannels();
	await page.addInitScript(() => {
		Object.assign(window, {
			audioStreamer: {
				version: 1,
				openSettings: async (destination: string) => {
					document.documentElement.dataset.lastSettings = destination;
				},
			},
		});
	});
	await page.route("**/api/host/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		let json: unknown = channels.handle(path, route.request()) ?? {};
		if (path.endsWith("/permissions/request")) {
			requests++;
			await new Promise<void>((resolve) => {
				finishRequest = resolve;
			});
			json = { supported: true, recording };
		} else if (path.endsWith("/permissions"))
			json = { supported: true, recording };
		else if (path.endsWith("/windows")) {
			sourceReads++;
			json = { windows: [], helperConnected: true };
		} else if (path.endsWith("/info"))
			json = { ip: "", devUiPort: 5173, prodUiPort: 3456 };
		await route.fulfill({ json });
	});
	await page.goto("/host");
	const setup = page.getByRole("dialog", { name: "Mac setup" });
	await expect(
		setup.getByRole("button", { name: "Request access" }),
	).toBeVisible();
	expect(requests).toBe(0);
	expect(sourceReads).toBe(0);
	await setup.screenshot({ path: testInfo.outputPath("recording-setup.png") });
	const setupBounds = await setup.boundingBox();
	const helpTrigger = setup.getByRole("button", {
		name: "Phone can’t connect?",
	});
	await helpTrigger.click();
	const help = page.getByRole("dialog", { name: "Phone can’t connect?" });
	await expect(help).toBeVisible();
	await expect(
		help.getByRole("button", { name: "Close connection help" }),
	).toBeFocused();
	expect(await setup.boundingBox()).toEqual(setupBounds);
	await help
		.getByRole("button", { name: "Open Local Network settings" })
		.click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-last-settings",
		"network",
	);
	await help.getByRole("button", { name: "Open Firewall settings" }).click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-last-settings",
		"firewall",
	);
	await help.screenshot({ path: testInfo.outputPath("connection-help.png") });
	await page.keyboard.press("Escape");
	await expect(help).toHaveCount(0);
	await expect(setup).toBeVisible();
	await expect(helpTrigger).toBeFocused();
	const before = await page.getByTestId("step-select-input").boundingBox();
	await setup.getByRole("button", { name: "Close Mac setup" }).click();
	await expect(setup).toHaveCount(0);
	const after = await page.getByTestId("step-select-input").boundingBox();
	expect(after?.y).toBe(before?.y);
	const wifiStep = page.getByTestId("step-connect-wifi");
	const wifiBounds = await wifiStep.boundingBox();
	const wifiHelp = wifiStep.getByRole("button", {
		name: "Phone can’t connect?",
	});
	await wifiHelp.click();
	await expect(help).toBeVisible();
	expect(await wifiStep.boundingBox()).toEqual(wifiBounds);
	await help.getByRole("button", { name: "Done", exact: true }).click();
	await expect(help).toHaveCount(0);
	await expect(wifiHelp).toBeFocused();
	await page.getByRole("button", { name: "Mac setup" }).click();
	const action = setup.getByTestId("recording-primary-action");
	await action.hover();
	const actionBefore = await action.boundingBox();
	const colorBefore = await action.evaluate(
		(element) => getComputedStyle(element).backgroundColor,
	);
	await action.click();
	await expect.poll(() => requests).toBe(1);
	await expect(action).toHaveText("Request access");
	await expect(action).toHaveAttribute("aria-disabled", "true");
	await expect(setup.getByText("Respond to the macOS prompt.")).toBeVisible();
	expect(await action.boundingBox()).toEqual(actionBefore);
	expect(
		await action.evaluate(
			(element) => getComputedStyle(element).backgroundColor,
		),
	).toBe(colorBefore);
	finishRequest?.();
	await expect(action).toHaveText("Open System Settings");
	expect(await action.boundingBox()).toEqual(actionBefore);
	await expect(setup.getByRole("button", { name: "Check again" })).toHaveCount(
		0,
	);
	expect(requests).toBe(1);
	await setup.getByRole("button", { name: "Close Mac setup" }).click();
	await page.getByTestId("step-select-input").click();
	await page.getByRole("button", { name: "Set up application audio" }).click();
	await expect(setup).toBeVisible();
	await expect(
		page.getByRole("dialog").getByTestId("input-option"),
	).toHaveCount(0);
	recording = "granted";
	await expect(setup).toHaveCount(0, { timeout: 10000 });
	await expect.poll(() => sourceReads).toBeGreaterThan(0);
	await page.getByTestId("done-button").click();
	recording = "missing";
	await page.getByTestId("advanced-button").click();
	await expect(setup).toBeVisible({ timeout: 10000 });
	await page.setViewportSize({ width: 390, height: 844 });
	await setup.screenshot({
		path: testInfo.outputPath("recording-setup-narrow.png"),
	});
	await expect(
		setup.getByRole("button", { name: "Open System Settings" }),
	).toBeVisible();
	await helpTrigger.click();
	await expect(help).toBeVisible();
	const helpBounds = await help.boundingBox();
	expect(helpBounds?.width).toBeLessThanOrEqual(390 - 32);
	await help.screenshot({
		path: testInfo.outputPath("connection-help-narrow.png"),
	});
	await page.mouse.click(5, 5);
	await expect(help).toHaveCount(0);
	await expect(helpTrigger).toBeFocused();
});
