// @vitest-environment node
import { build } from "vite";
import { describe, expect, it } from "vitest";
import rendererConfig from "../../vite.config";

function buildFixture(source: string, external: string[] = []) {
	const config = rendererConfig({ command: "build", mode: "production" });
	return build({
		configFile: false,
		logLevel: "silent",
		plugins: [
			config.plugins,
			{
				name: "renderer-fixture",
				resolveId(id) {
					if (id === "entry" || id === "./lazy") return id;
				},
				load(id) {
					if (id === "entry") return source;
					if (id === "./lazy") return "export default 42;";
				},
			},
		],
		build: {
			write: false,
			rollupOptions: { input: "entry", external },
		},
	});
}

describe("packaged renderer dependencies", () => {
	it("rejects the unresolved imports shipped in Windows 1.0.5", async () => {
		await expect(
			buildFixture(
				'import scheduler from "scheduler"; import dijkstra from "dijkstrajs"; console.log(scheduler, dijkstra);',
				["scheduler", "dijkstrajs"],
			),
		).rejects.toThrow(
			"Renderer dependencies must be bundled: scheduler, dijkstrajs",
		);
	});

	it("rejects external dynamic imports", async () => {
		await expect(
			buildFixture('import("scheduler").then(console.log);', ["scheduler"]),
		).rejects.toThrow("Renderer dependencies must be bundled: scheduler");
	});

	it("allows generated lazy chunks", async () => {
		await expect(
			buildFixture('import("./lazy").then(console.log);'),
		).resolves.toBeDefined();
	});
});
