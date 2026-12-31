import fs from "node:fs";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rendererRouter } from "./renderer-files";

let server: Server;
let directory: string;
let origin: string;
const script = "window.loaded = true;\n".repeat(1000);

beforeAll(async () => {
	directory = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-renderer-"));
	fs.mkdirSync(path.join(directory, "assets"));
	fs.writeFileSync(path.join(directory, "assets", "index-abc123.js"), script);
	fs.writeFileSync(
		path.join(directory, "index.html"),
		"<!doctype html><title>DiscoFish</title>",
	);
	const app = express();
	app.use(rendererRouter(directory));
	await new Promise<void>((resolve) => {
		server = app.listen(0, "127.0.0.1", resolve);
	});
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("Missing HTTP port");
	origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
	await new Promise<void>((resolve, reject) =>
		server.close((error) => (error ? reject(error) : resolve())),
	);
	fs.rmSync(directory, { recursive: true, force: true });
});

describe("listener asset delivery", () => {
	it("compresses hashed assets and permits caching without changing their content", async () => {
		const res = await fetch(`${origin}/assets/index-abc123.js`, {
			headers: { "Accept-Encoding": "gzip" },
		});
		expect(res.headers.get("content-encoding")).toBe("gzip");
		expect(res.headers.get("vary")).toContain("Accept-Encoding");
		expect(res.headers.get("cache-control")).toContain("immutable");
		expect(await res.text()).toBe(script);
	});

	it("supports uncompressed clients and revalidates the HTML entry point", async () => {
		const res = await fetch(`${origin}/assets/index-abc123.js`, {
			headers: { "Accept-Encoding": "identity" },
		});
		expect(res.headers.get("content-encoding")).toBeNull();
		expect(await res.text()).toBe(script);
		const page = await fetch(`${origin}/`);
		expect(page.headers.get("cache-control")).toContain("max-age=0");
		expect(await page.text()).toContain("DiscoFish");
	});

	it("keeps SPA navigation and does not turn missing API routes into HTML", async () => {
		expect(await (await fetch(`${origin}/host/advanced`)).text()).toContain(
			"DiscoFish",
		);
		expect((await fetch(`${origin}/api/missing`)).status).toBe(404);
	});
});
