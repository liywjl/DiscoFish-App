import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
	...base,
	testMatch: [
		"channel-colours.spec.ts",
		"channel-themes.spec.ts",
		"listener-population.spec.ts",
	],
	globalSetup: undefined,
	reporter: "list",
	use: { ...base.use, baseURL: "http://127.0.0.1:5174" },
	webServer: {
		command: "pnpm exec vite --port 5174",
		port: 5174,
		reuseExistingServer: true,
	},
});
