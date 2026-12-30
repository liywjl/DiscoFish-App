import { expect, test } from "@playwright/test";
import { FakeHostChannels } from "../fixtures/fake-host-channels";
import { routeListenerSocket } from "../fixtures/listener-socket";

test("advanced host preserves duplicate sources on refresh and contains sharing panels", async ({
	page,
}) => {
	const channels = new FakeHostChannels();
	const captures: number[] = [];
	const windows = [
		{ windowID: 11, ownerPID: 101, ownerAppName: "AU Lab", title: "Untitled" },
		{ windowID: 22, ownerPID: 202, ownerAppName: "AU Lab", title: "Untitled" },
	];
	await page.route("**/api/**", async (route) => {
		const path = new URL(route.request().url()).pathname;
		const body = route.request().postDataJSON();
		let json: unknown = channels.handle(path, route.request()) ?? {};
		if (path === "/api/host/permissions") {
			json = { supported: true, recording: "granted" };
		} else if (path === "/api/host/windows")
			json = { windows, helperConnected: true };
		else if (path === "/api/host/info")
			json = { ip: "192.168.123.123", devUiPort: 5173, prodUiPort: 3456 };
		else if (path === "/api/host/p2p")
			json = {
				supported: true,
				host: { enabled: true, pairingCode: "a".repeat(64), connectedPeers: 0 },
			};
		else if (path === "/api/host/audio-devices")
			json = {
				devices: [
					{
						id: 99,
						uid: "interface",
						name: "Audio interface",
						channelCount: 8,
					},
				],
			};
		else if (path === "/api/host/start-device")
			json = channels.startDevice(body, `device_99_${body.firstChannel}`);
		else if (path === "/api/host/start-window") captures.push(body.windowID);
		await route.fulfill({ json });
	});
	await routeListenerSocket(page);
	await page.goto("/host/advanced");
	const card = page.getByTestId("channel-card").first();
	await expect(card).toBeVisible();
	await card.getByTestId("channel-name-input").fill("Music");
	await card.getByTestId("channel-name-input").blur();
	await card.getByTestId("select-inputs-button").click();
	const choices = page.getByTestId("input-option");
	await expect(choices).toHaveCount(2);
	await choices.nth(1).click();
	await expect(choices.nth(1)).toHaveAttribute("aria-pressed", "true");
	await expect(choices.nth(0)).toHaveAttribute("aria-pressed", "false");
	await choices.nth(0).click();
	await page.getByTestId("done-button").click();
	await expect.poll(() => channels.list()[0]?.streamIds.length).toBe(2);
	expect(captures).toEqual([22, 11]);
	await page.reload();
	await expect(card.getByTestId("channel-name-input")).toHaveValue("Music");
	await expect(card.getByTestId("remove-input-button")).toHaveCount(2);
	expect(captures).toEqual([22, 11]);

	await card.getByTestId("select-inputs-button").click();
	await page.getByRole("radio", { name: /Specific channel pair/ }).click();
	await page.getByLabel("Audio input device").selectOption("interface");
	await page.getByRole("button", { name: "3–4", exact: true }).click();
	await page.getByTestId("apply-audio-settings").click();
	await expect
		.poll(() => channels.list()[0]?.streamIds)
		.toContain("device_99_3");
	await page.getByTestId("done-button").click();
	await page.reload();
	await card.getByTestId("select-inputs-button").click();
	await expect(page.getByLabel("Audio input device")).toHaveValue("interface");
	await expect(
		page.getByRole("button", { name: "3–4", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	for (const width of [1280, 700, 390]) {
		await page.setViewportSize({ width, height: 850 });
		const settings = page.getByTestId("input-audio-settings");
		await expect(settings).toBeVisible();
		expect(
			await settings.evaluate((el) => el.scrollWidth <= el.clientWidth),
		).toBe(true);
		await expect(page.getByTestId("done-button")).toBeInViewport();
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.screenshot({ path: "/tmp/discofish-audio-settings.png" });
	await page.getByTestId("done-button").click();

	for (const width of [1280, 900]) {
		await page.setViewportSize({ width, height: 900 });
		for (const tab of ["browser", "app"]) {
			await page.getByTestId(`listen-tab-${tab}`).click();
			await expect(page.getByTestId(`listen-tab-${tab}`)).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			const panel = page.getByTestId(`listen-path-${tab}`);
			await expect(panel).toBeVisible();
			await expect(panel.locator("..")).toHaveCSS("opacity", "1");
			const sizes = await panel.evaluate((element) => {
				const section = element.closest("section");
				if (!section) throw new Error("Listen panel is outside a section");
				const bounds = section.getBoundingClientRect();
				return {
					outerWidth: section.clientWidth,
					contentWidth: section.scrollWidth,
					overflowing: [...element.querySelectorAll("*")]
						.filter((child) => {
							const rect = child.getBoundingClientRect();
							return (
								rect.width > 0 &&
								(rect.right > bounds.right + 1 || rect.left < bounds.left - 1)
							);
						})
						.map((child) => child.tagName),
				};
			});
			expect(sizes.contentWidth).toBeLessThanOrEqual(sizes.outerWidth);
			expect(sizes.overflowing).toEqual([]);
		}
	}
	await page.screenshot({
		path: "/tmp/discofish-advanced-fixed.png",
		fullPage: true,
	});
});
