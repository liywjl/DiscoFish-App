import { expect, test } from "@playwright/test";
import { FakeHostChannels } from "../fixtures/fake-host-channels";
import { routeListenerSocket } from "../fixtures/listener-socket";

test("microphones preserve the dense picker, request on selection, and coexist with applications", async ({
	page,
}, testInfo) => {
	const channels = new FakeHostChannels();
	let permission = "not-determined";
	let allow = false;
	let starts = 0;
	let devices = [
		{ id: 7, uid: "built-in", name: "MacBook Pro Microphone", channelCount: 1 },
		{ id: 8, uid: "usb", name: "USB Microphone", channelCount: 1 },
	];
	const activeStreamIds: string[] = [];
	await page.route("**/api/host/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		const body = route.request().postDataJSON();
		let json: unknown = channels.handle(path, route.request()) ?? {};
		let status = 200;
		if (path.endsWith("/permissions"))
			json = { supported: true, recording: "granted" };
		else if (path.endsWith("/windows"))
			json = {
				helperConnected: true,
				windows: Array.from({ length: 12 }, (_, index) => ({
					windowID: index + 1,
					ownerPID: index + 100,
					ownerAppName: `Application ${index + 1}`,
					title: "Audio",
				})),
			};
		else if (path.endsWith("/microphones"))
			json = { supported: true, permission, devices, activeStreamIds };
		else if (path.endsWith("/start-microphone")) {
			starts++;
			if (!allow) {
				permission = "denied";
				status = 403;
				json = { error: "Allow microphone access in System Settings." };
			} else {
				permission = "granted";
				const streamId = `microphone_${body.deviceUID}_1`;
				activeStreamIds.push(streamId);
				json = channels.startMicrophone(body, streamId);
			}
		} else if (path.endsWith("/info"))
			json = { ip: "", devUiPort: 5173, prodUiPort: 3456 };
		await route.fulfill({ json, status });
	});
	await routeListenerSocket(page);
	await page.setViewportSize({ width: 1400, height: 900 });
	await page.goto("/host/advanced");
	await page.getByTestId("select-inputs-button").first().click();
	const applications = page.getByTestId("input-option");
	await expect(applications).toHaveCount(12);
	const columns = await applications.evaluateAll((tiles) => {
		const top = tiles[0].getBoundingClientRect().top;
		return tiles.filter((tile) => tile.getBoundingClientRect().top === top)
			.length;
	});
	expect(columns).toBeGreaterThan(2);
	await applications.first().click();
	await expect(page.getByTestId("selected-count")).toHaveText(
		"1 input selected",
	);
	await page.getByRole("tab", { name: "Microphones", exact: true }).click();
	await expect(page.getByTestId("microphone-option")).toHaveCount(2);
	expect(starts).toBe(0);
	const builtIn = page.getByRole("button", {
		name: "MacBook Pro Microphone",
		exact: true,
	});
	await builtIn.click();
	await expect(page.getByRole("alert")).toContainText(
		"Allow microphone access",
	);
	await expect(
		page.getByRole("button", { name: "Open System Settings" }),
	).toBeVisible();
	await expect(builtIn).toHaveAttribute("aria-pressed", "false");
	await expect(page.getByRole("dialog", { name: "Mac setup" })).toHaveCount(0);
	allow = true;
	await builtIn.click();
	await expect(builtIn).toHaveAttribute("aria-pressed", "true");
	await page
		.getByRole("button", { name: "USB Microphone", exact: true })
		.click();
	await expect(page.getByTestId("selected-count")).toHaveText(
		"3 inputs selected",
	);
	await page
		.getByTestId("modal-content")
		.screenshot({ path: testInfo.outputPath("microphones.png") });
	for (const width of [1280, 700, 390]) {
		await page.setViewportSize({ width, height: 850 });
		await expect(page.getByTestId("done-button")).toBeInViewport();
		expect(
			await page
				.getByTestId("modal-content")
				.evaluate((element) => element.scrollWidth <= element.clientWidth),
		).toBe(true);
	}
	await page.setViewportSize({ width: 1400, height: 900 });
	devices = devices.filter((device) => device.uid !== "usb");
	await page.getByRole("button", { name: "Refresh microphones" }).click();
	const usb = page.getByRole("button", { name: "USB Microphone", exact: true });
	await expect(usb).toContainText("Disconnected");
	await usb.click();
	await expect(page.getByTestId("selected-count")).toHaveText(
		"2 inputs selected",
	);
	await page.getByRole("tab", { name: "Applications", exact: true }).click();
	await expect(applications.first()).toHaveAttribute("aria-pressed", "true");
});

test("microphones can be selected without screen recording access", async ({
	page,
}) => {
	const consoleErrors: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error") consoleErrors.push(message.text());
	});
	page.on("pageerror", (error) => consoleErrors.push(error.message));
	const channels = new FakeHostChannels();
	await page.route("**/api/host/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		const body = route.request().postDataJSON();
		let json: unknown = channels.handle(path, route.request()) ?? {};
		if (path.endsWith("/permissions"))
			json = { supported: true, recording: "missing" };
		else if (path.endsWith("/microphones"))
			json = {
				supported: true,
				permission: "granted",
				devices: [{ id: 1, uid: "mic", name: "Microphone", channelCount: 1 }],
				activeStreamIds: [],
			};
		else if (path.endsWith("/start-microphone"))
			json = channels.startMicrophone(body, "microphone_1_1");
		await route.fulfill({ json });
	});
	await routeListenerSocket(page);
	await page.goto("/host");
	await page.getByRole("button", { name: "Close Mac setup" }).click();
	await page.getByTestId("step-select-input").click();
	await expect(
		page.getByRole("button", { name: "Set up application audio" }),
	).toBeVisible();
	await page.getByRole("tab", { name: "Microphones", exact: true }).click();
	await page.getByRole("button", { name: "Microphone", exact: true }).click();
	await expect(page.getByTestId("selected-count")).toHaveText(
		"1 input selected",
	);
	await page.getByTestId("done-button").click();
	const remove = page.getByRole("button", {
		name: "Remove Microphone",
		exact: true,
	});
	await remove.focus();
	await page.keyboard.press("Enter");
	await expect(remove).toHaveCount(0);
	await expect(page.getByTestId("modal-content")).toHaveCount(0);
	await page.getByTestId("step-select-input").focus();
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("modal-content")).toBeVisible();
	expect(consoleErrors).toEqual([]);
});
