import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";
import { createServer } from "vite";

test("development startup builds the listener after Forge clears its output", async () => {
	const project = fileURLToPath(new URL("../", import.meta.url));
	const fixture = fs.mkdtempSync(path.join(project, ".test-dev-listener-"));
	const originalDirectory = process.cwd();
	let server;
	try {
		fs.copyFileSync(
			path.join(project, "vite.config.ts"),
			path.join(fixture, "vite.config.ts"),
		);
		fs.symlinkSync(path.join(project, "src"), path.join(fixture, "src"));
		fs.writeFileSync(
			path.join(fixture, "index.html"),
			'<script type="module" src="/listener.js"></script>',
		);
		fs.writeFileSync(
			path.join(fixture, "listener.js"),
			'document.body.textContent = "DiscoFish listener"',
		);
		process.chdir(fixture);
		server = await createServer({
			configFile: path.join(fixture, "vite.config.ts"),
			logLevel: "silent",
		});

		const directory = path.join(fixture, ".vite/renderer/main_window");
		const html = fs.readFileSync(path.join(directory, "index.html"), "utf8");
		const script = html.match(/src="(\/assets\/[^"]+\.js)"/);
		assert.ok(script, "the listener HTML references a bundled script");
		assert.match(
			fs.readFileSync(path.join(directory, script[1]), "utf8"),
			/DiscoFish listener/,
		);
	} finally {
		await server?.close();
		process.chdir(originalDirectory);
		fs.rmSync(fixture, { recursive: true, force: true });
	}
});
