import { randomUUID } from "node:crypto";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.DISCOFISH_LAB_PORT ?? 3477);
const output =
	process.env.DISCOFISH_LAB_OUTPUT ??
	path.resolve(__dirname, "test-results/lab");
process.env.DISCOFISH_LAB_TOKEN ??= randomUUID();

export default defineConfig({
	testDir: "./e2e-lab",
	workers: 1,
	fullyParallel: false,
	forbidOnly: true,
	retries: 0,
	timeout: 30000,
	expect: { timeout: 10000 },
	outputDir: path.join(output, "browser-artifacts"),
	reporter: [
		["list"],
		["json", { outputFile: path.join(output, "browser-results.json") }],
		[
			"html",
			{ outputFolder: path.join(output, "browser-report"), open: "never" },
		],
	],
	use: {
		baseURL: `http://127.0.0.1:${port}`,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
	},
	webServer: {
		command: "node ../scripts/verification/browser-server.mjs",
		url: `http://127.0.0.1:${port}/`,
		reuseExistingServer: false,
		timeout: 30000,
		env: {
			DISCOFISH_LAB_PORT: String(port),
			DISCOFISH_LAB_TOKEN: process.env.DISCOFISH_LAB_TOKEN,
		},
	},
	projects: [
		{
			name: "chromium-desktop",
			use: {
				browserName: "chromium",
				viewport: { width: 1280, height: 800 },
				launchOptions: { args: ["--mute-audio"] },
			},
		},
		{
			name: "chromium-phone-layout",
			use: {
				browserName: "chromium",
				launchOptions: { args: ["--mute-audio"] },
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
			},
		},
		{
			name: "firefox-desktop",
			use: { browserName: "firefox", viewport: { width: 1280, height: 800 } },
		},
		{
			name: "webkit-desktop",
			use: { browserName: "webkit", viewport: { width: 1280, height: 800 } },
		},
		{
			name: "webkit-phone-layout",
			use: {
				browserName: "webkit",
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
			},
		},
	],
});
