// @vitest-environment node
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

let server: ServerApi;
let directory: string;
let file: string;
let port: number;
const sockets: WebSocket[] = [];
const token = "listener-settings-test";

async function start() {
	const reservation = net.createServer().listen(0, "127.0.0.1");
	await once(reservation, "listening");
	port = (reservation.address() as net.AddressInfo).port;
	await new Promise<void>((resolve) => reservation.close(() => resolve()));
	server = createAudioServer({
		port,
		controlToken: token,
		listenerSettingsFile: file,
	});
	await server.ready;
}

beforeEach(async () => {
	directory = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-settings-"));
	file = path.join(directory, "listener-settings.json");
	await start();
});

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
	fs.rmSync(directory, { recursive: true, force: true });
});

function nextSettings(socket: WebSocket): Promise<boolean> {
	return new Promise((resolve) => {
		function receive(data: WebSocket.RawData) {
			const message = JSON.parse(data.toString());
			if (message.type !== "listener_settings") return;
			socket.off("message", receive);
			resolve(message.animatedThemes);
		}
		socket.on("message", receive);
	});
}

function connect() {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	sockets.push(socket);
	return { socket, initial: nextSettings(socket) };
}

function change(animatedThemes: unknown, authenticated = true) {
	return fetch(`http://127.0.0.1:${port}/api/host/listener-settings`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-control-token": authenticated ? token : "",
		},
		body: JSON.stringify({ animatedThemes }),
	});
}

it("defaults off, updates every listener, and restores the host choice after restart", async () => {
	const first = connect();
	const second = connect();
	expect(await first.initial).toBe(false);
	expect(await second.initial).toBe(false);
	const updates = [nextSettings(first.socket), nextSettings(second.socket)];
	expect((await change(true)).status).toBe(200);
	expect(await Promise.all(updates)).toEqual([true, true]);
	expect(await connect().initial).toBe(true);
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
	await start();
	const restored = connect();
	expect(await restored.initial).toBe(true);
	const disabled = nextSettings(restored.socket);
	expect((await change(false)).status).toBe(200);
	expect(await disabled).toBe(false);
	expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({
		animatedThemes: false,
	});
});

it("rejects listener writes and invalid values, and keeps the old choice if saving fails", async () => {
	expect((await change(true, false)).status).toBe(403);
	expect((await change("true")).status).toBe(400);
	fs.mkdirSync(file);
	expect((await change(true)).status).toBe(500);
	const response = await fetch(
		`http://127.0.0.1:${port}/api/host/listener-settings`,
		{
			headers: { "x-control-token": token },
		},
	);
	expect(await response.json()).toEqual({ animatedThemes: false });
	expect(await connect().initial).toBe(false);
});
