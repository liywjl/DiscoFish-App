import { readFile } from "node:fs/promises";
import { SUPPORT_ISSUE_URL } from "@discofish/protocol";
import { expect, type Page, test } from "@playwright/test";

async function reportPreview(page: Page) {
	const preview = await page.locator("dialog pre").textContent();
	if (preview === null) throw new Error("Report preview has no JSON text");
	return preview;
}

test("reviews and downloads a bounded listener report without host access or automatic upload", async ({
	page,
}) => {
	const uploads: string[] = [];
	page.on("request", (request) => {
		if (request.method() === "POST") uploads.push(request.url());
	});
	await page.goto("/");
	await page
		.getByRole("button", { name: "Report a problem", exact: true })
		.click();
	await page.getByRole("combobox").selectOption("no-audio");
	await page
		.getByRole("button", { name: "Collect diagnostics", exact: true })
		.click();
	await expect(
		page.getByText("host: not-collected", { exact: false }),
	).toBeVisible();
	await page.getByText("View exact JSON", { exact: true }).click();
	const preview = await reportPreview(page);
	const file = page.waitForEvent("download");
	await page.getByRole("button", { name: "Save report", exact: true }).click();
	const download = await file;
	expect(download.suggestedFilename()).toMatch(
		/^discofish-report-[a-z0-9-]+\.json$/,
	);
	const text = await readFile(await download.path(), "utf8");
	expect(text).toBe(preview);
	expect(Buffer.byteLength(text)).toBeLessThan(256 * 1024);
	const report = JSON.parse(text);
	expect(report.kind).toBe("discofish-support-report");
	expect(report.symptom).toBe("no-audio");
	expect(text).not.toMatch(/127\.0\.0\.1|controlToken|pairingCode/);
	expect(uploads).toEqual([]);
	await expect(
		page.getByRole("link", { name: "Open GitHub issue" }),
	).toHaveAttribute("href", SUPPORT_ISSUE_URL);
});

test("host capture failure retains listener evidence and shows the missing host", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.assign(window, { audioStreamer: { controlToken: "fixture-token" } });
	});
	await page.route("**/api/host/support", (route) =>
		route.fulfill({ status: 503 }),
	);
	await page.goto("/");
	await page
		.getByRole("button", { name: "Report a problem", exact: true })
		.click();
	await page
		.getByRole("button", { name: "Collect diagnostics", exact: true })
		.click();
	await expect(
		page.getByText("host: unavailable", { exact: false }),
	).toBeVisible();
	await expect(
		page.getByText("listener: available", { exact: false }),
	).toBeVisible();
});

function playThroughAudioElement() {
	const NativeAudioContext = window.AudioContext;
	window.AudioContext = class extends NativeAudioContext {
		constructor(options?: AudioContextOptions) {
			super({ sampleRate: 48_000, ...options });
		}
	};
}

test("captures blocked audio output in a reviewable report", async ({
	page,
}) => {
	await page.addInitScript(playThroughAudioElement);
	await page.addInitScript(() => {
		HTMLMediaElement.prototype.play = () =>
			Promise.reject(
				new DOMException("Synthetic playback denial", "NotAllowedError"),
			);
	});
	await page.goto("/");
	await expect(page.getByTestId("channel-option")).toHaveCount(2);
	await page.getByRole("button", { name: "Play", exact: true }).click();
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					window.discofishDiagnostics.snapshot().counts["output.play-failed"] ??
					0,
			),
		)
		.toBeGreaterThan(0);
	await page
		.getByRole("button", { name: "Report a problem", exact: true })
		.click();
	await page.getByRole("combobox").selectOption("no-audio");
	await page
		.getByRole("button", { name: "Collect diagnostics", exact: true })
		.click();
	await page.getByText("View exact JSON", { exact: true }).click();
	const report = JSON.parse(await reportPreview(page));
	expect(report.sources[0].snapshot.events).toContainEqual(
		expect.objectContaining({
			name: "output.play-failed",
			values: { reason: 1 },
		}),
	);
});
