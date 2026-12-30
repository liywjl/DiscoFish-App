import path from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig } from "vite";
import { loopbackOrigin } from "./src/main/lib/loopback";
import { DEFAULT_HOST_PORT, VITE_DEV_PORT } from "./src/shared/ports";

export default defineConfig(() => {
	return {
		plugins: [
			react(),
			{
				name: "build-listener-for-development-host",
				apply: "serve",
				async configureServer() {
					// Forge clears .vite before starting; phones need the static listener.
					await build({ configFile: path.join(__dirname, "vite.config.ts") });
				},
			},
			{
				name: "require-bundled-renderer-dependencies",
				generateBundle(_options, bundle) {
					for (const output of Object.values(bundle)) {
						if (output.type !== "chunk") continue;
						const imports = [...output.imports, ...output.dynamicImports];
						const externalImports = imports.filter(
							(id) => !Object.hasOwn(bundle, id),
						);
						if (externalImports.length > 0) {
							this.error(
								`Renderer dependencies must be bundled: ${externalImports.join(", ")}`,
							);
						}
					}
				},
			},
		],
		root: ".",
		// The packaged renderer is served over HTTP. Absolute asset paths also
		// work when opening/reloading nested routes such as /host/advanced.
		base: "/",
		resolve: {
			alias: {
				"@": path.resolve(__dirname, "src/renderer"),
				"@resources": path.resolve(__dirname, "resources"),
			},
		},
		server: {
			host: true,
			port: VITE_DEV_PORT,
			strictPort: true,
			proxy: {
				"/api": {
					target: loopbackOrigin(DEFAULT_HOST_PORT),
					// Preserve Host so the listener's Origin check also works on LAN.
					changeOrigin: false,
					ws: true,
				},
			},
		},
		build: {
			outDir: ".vite/renderer/main_window",
			emptyOutDir: true,
		},
	};
});
