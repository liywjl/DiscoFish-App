// @vitest-environment node
import path from "node:path";
import type { Rollup } from "vite";
import { build } from "vite";
import { expect, it } from "vitest";
import rendererConfig from "../../vite.config";

const HOST_ONLY = ["renderer/host/", "react-router", "react-tooltip"];
const LOADED_WHEN_NEEDED = ["node_modules/qrcode", "node_modules/opus-decoder"];

async function buildRenderer() {
	const config = rendererConfig({ command: "build", mode: "production" });
	const result = await build({
		...config,
		configFile: false,
		logLevel: "silent",
		root: path.resolve(__dirname, "../.."),
		build: { ...config.build, write: false },
	});
	return (result as Rollup.RollupOutput).output.filter(
		(output) => output.type === "chunk",
	);
}

function modulesLoadedWith(
	entry: Rollup.OutputChunk,
	chunks: Rollup.OutputChunk[],
) {
	const chunkNamed = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
	const loaded = new Set([entry]);
	for (const chunk of loaded) {
		for (const name of chunk.imports) {
			const imported = chunkNamed.get(name);
			if (imported) loaded.add(imported);
		}
	}
	return [...loaded].flatMap((chunk) => chunk.moduleIds);
}

it("sends a guest only what the listening page needs", async () => {
	const chunks = await buildRenderer();
	const entry = chunks.find((chunk) => chunk.isEntry);
	if (!entry) throw new Error("The renderer has no entry");

	const modules = modulesLoadedWith(entry, chunks);
	const unwanted = modules.filter((id) =>
		[...HOST_ONLY, ...LOADED_WHEN_NEEDED].some((part) => id.includes(part)),
	);

	expect(modules.some((id) => id.includes("guest/GuestPage"))).toBe(true);
	expect(unwanted).toEqual([]);
}, 30_000);
