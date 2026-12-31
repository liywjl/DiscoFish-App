// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import { afterEach, expect, it, vi } from "vitest";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";
import { createHttpApp } from "./http-app";

const TOKEN = "d".repeat(64);
let server: ServerApi | undefined;

afterEach(async () => {
	await server?.close();
	server = undefined;
});

async function startServer() {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	return `http://127.0.0.1:${server.state.port}`;
}

function postJson(url: string, body: string, token?: string) {
	return fetch(url, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(token ? { "x-control-token": token } : {}),
		},
		body,
	});
}

// Parsing buffers the whole body, so it's only worth doing for the token holder.
it("doesn't parse a request body from someone without the token", async () => {
	const origin = await startServer();

	const response = await postJson(`${origin}/`, "{ not json");

	expect(response.status).not.toBe(400);
});

it("still parses the body of a host API request", async () => {
	const origin = await startServer();

	const response = await postJson(
		`${origin}/api/host/channel-command`,
		"{ not json",
		TOKEN,
	);

	expect(response.status).toBe(400);
});

// Node only discards an unread body when the response finishes, which a client
// that never reads can put off for good, and every chunk stays in memory until
// then. A large file ahead of the request holds its response back.
it("discards the body of a request from someone without the token", async () => {
	const rendererDirectory = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-bodies-"),
	);
	fs.writeFileSync(path.join(rendererDirectory, "index.html"), "<html>");
	fs.writeFileSync(
		path.join(rendererDirectory, "big.js"),
		Buffer.alloc(64 * 1024 * 1024),
	);
	const { app } = createHttpApp({
		controlToken: TOKEN,
		devOrigins: [],
		rendererDirectory,
		hostRoutes: [express.Router()],
	});
	const requests: http.IncomingMessage[] = [];
	const plain = http.createServer((request, response) => {
		requests.push(request);
		app(request, response);
	});
	await new Promise<void>((resolve) => plain.listen(0, "127.0.0.1", resolve));
	const { port } = plain.address() as AddressInfo;
	const host = `Host: 127.0.0.1:${port}`;
	const socket = net.connect(port, "127.0.0.1");
	socket.on("error", () => undefined);
	socket.pause();

	socket.write(`GET /big.js HTTP/1.1\r\n${host}\r\n\r\n`);
	await delay(100);
	socket.write(
		`POST /api/host/channel-command HTTP/1.1\r\n${host}\r\nTransfer-Encoding: chunked\r\n\r\n`,
	);
	socket.write("1\r\nx\r\n".repeat(1000));
	await vi.waitFor(() => expect(requests).toHaveLength(2));
	await delay(100);
	const unread = requests[1].readableLength;
	socket.destroy();
	plain.closeAllConnections();
	await new Promise((resolve) => plain.close(resolve));

	expect(unread).toBe(0);
});
