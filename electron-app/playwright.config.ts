import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "./e2e",
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: 0,
	workers: 1,
	reporter: "html",
	timeout: 60 * 1000,

	use: {
		baseURL: "http://127.0.0.1:5173",
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
		headless: true,
	},

	// Waits for the audio server on 3456, which comes up after Vite. See the file
	// for why that wait can't just be webServer.port.
	globalSetup: "./e2e/global-setup.ts",

	webServer: {
		command: "npm run dev -- -- --in-background",
		port: 5173,
		reuseExistingServer: true,
		timeout: 120 * 1000,
	},

	projects: [
		{
			name: "electron",
			use: {
				...devices["Desktop Chrome"],
			},
		},
	],
});
