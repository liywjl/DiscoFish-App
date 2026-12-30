import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "src/renderer"),
			"@resources": path.resolve(__dirname, "resources"),
		},
	},
	test: {
		maxWorkers: process.env.DISCOFISH_LAB_OUTPUT ? 2 : undefined,
		reporters: process.env.DISCOFISH_LAB_OUTPUT
			? ["default", "json"]
			: ["default"],
		outputFile: process.env.DISCOFISH_LAB_OUTPUT
			? path.join(process.env.DISCOFISH_LAB_OUTPUT, "desktop-results.json")
			: undefined,
		environment: "jsdom",
		setupFiles: ["./vitest.setup.ts"],
		globals: true,
		include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
		exclude: ["**/node_modules/**", "**/dist/**", "**/e2e/**"],
	},
});
