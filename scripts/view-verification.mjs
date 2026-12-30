#!/usr/bin/env node
import { access, readFile, realpath } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { refreshEvidence } from "./verification/evidence.mjs";
import { renderReport } from "./verification/report.mjs";

if (process.argv.length !== 3)
	throw new Error("Usage: pnpm verify:view RUN_DIRECTORY");
const root = await realpath(process.argv[2]);
const types = {
	".html": "text/html",
	".json": "application/json",
	".js": "text/javascript",
	".css": "text/css",
	".png": "image/png",
	".webm": "video/webm",
	".svg": "image/svg+xml",
};
const server = http.createServer(async (request, response) => {
	try {
		if (request.headers.host !== "127.0.0.1:4174") {
			response.writeHead(403).end();
			return;
		}
		if (request.method !== "GET") {
			response.writeHead(405).end();
			return;
		}
		const pathname = decodeURIComponent(
			new URL(request.url, "http://127.0.0.1").pathname,
		);
		const filename = await realpath(
			path.join(root, pathname === "/" ? "index.html" : pathname),
		);
		if (!filename.startsWith(root + path.sep)) {
			response.writeHead(403).end();
			return;
		}
		let data = await readFile(filename);
		const hasSummary = await access(path.join(root, "summary.json")).then(
			() => true,
			() => false,
		);
		if (filename === path.join(root, "index.html") && hasSummary) {
			const summary = JSON.parse(
				await readFile(path.join(root, "summary.json"), "utf8"),
			);
			data = renderReport(refreshEvidence(root, summary));
		}
		response.writeHead(200, {
			"content-type": types[path.extname(filename)] ?? "text/plain",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
		});
		response.end(data);
	} catch {
		response.writeHead(404).end("Artifact not found");
	}
});
server.listen(4174, "127.0.0.1", () =>
	console.log("Local evidence viewer: http://127.0.0.1:4174 (Ctrl+C to stop)"),
);
