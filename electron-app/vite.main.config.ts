import { builtinModules } from "node:module";
import { defineConfig } from "vite";

export default defineConfig({
	build: {
		outDir: ".vite/main",
		lib: {
			entry: "src/main/main.ts",
			formats: ["cjs"],
			fileName: () => "main.js",
		},
		rollupOptions: {
			output: { inlineDynamicImports: false },
			external: [
				...builtinModules,
				/^@modelcontextprotocol\//,
				"zod",
				"electron",
				"path",
				"fs",
				"os",
				"url",
				"http",
				"https",
				/^node:/,
				"bufferutil",
				"utf-8-validate",
				// WASM codec with dynamic internal requires — must stay a
				// runtime require from node_modules, not be inlined by Rollup.
				"opusscript",
				// Cert generator for the https→http rescue redirect; loaded
				// lazily at runtime, keep it out of the bundle.
				"selfsigned",
				// hyperdht loads the udx-native addon relative to its package
				// dir; inlining it breaks that lookup ("Cannot find addon '.'").
				"hyperdht",
				"z32",
			],
		},
		minify: false,
		emptyOutDir: false,
	},
	resolve: {
		mainFields: ["module", "jsnext:main", "jsnext"],
	},
});
