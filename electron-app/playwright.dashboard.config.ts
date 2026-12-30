import path from "node:path";
import { defineConfig } from "@playwright/test";

const output =
	process.env.DISCOFISH_LAB_OUTPUT ??
	path.resolve(__dirname, "test-results/dashboard");
export default defineConfig({
	outputDir: path.join(output, "dashboard-artifacts"),
	reporter: [
		["list"],
		["json", { outputFile: path.join(output, "dashboard-results.json") }],
	],
	testDir: "./e2e-dashboard",
	workers: 1,
	forbidOnly: true,
	retries: 0,
	use: { browserName: "chromium" },
	projects: [
		{ name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
		{ name: "phone", use: { viewport: { width: 390, height: 844 } } },
	],
});
