// @vitest-environment node
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";
import { testChannel } from "../testing/channel";

const TOKEN = "h".repeat(64);
type Command = Record<string, unknown>;

const playerApp = {
	kind: "app",
	id: 7,
	title: "Mix - Part 1",
	appPid: 42,
	appName: "Player",
};

let server: ServerApi;
const sockets: WebSocket[] = [];

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
});

function api(path: string, body: unknown) {
	return fetch(`http://127.0.0.1:${server.state.port}/api/host/${path}`, {
		method: "POST",
		headers: { "x-control-token": TOKEN, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function connectHelper() {
	const socket = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/audio-input?token=${TOKEN}`,
	);
	sockets.push(socket);
	const commands: Command[] = [];
	socket.on("message", (raw) => {
		const command = JSON.parse(raw.toString());
		commands.push(command);
		if (command.type !== "start_capture") return;
		const { requestId } = command;
		socket.send(
			JSON.stringify({ type: "answer", requestId, streamId: "app_7" }),
		);
	});
	await once(socket, "open");
	return { socket, commands };
}

async function hostChannelWithAppInput() {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	server.state.channels.set("red", testChannel("red"));
	const helper = await connectHelper();
	await api("start-capture", { channelId: "red", source: playerApp });
	return helper;
}

function waitForHelperGone(helper: { socket: WebSocket }) {
	helper.socket.terminate();
	return vi.waitFor(() => expect(server.state.recorderConnected).toBe(false));
}

describe("capture helper restart", () => {
	it("restarts the captures its channels still list", async () => {
		const helper = await hostChannelWithAppInput();
		await waitForHelperGone(helper);

		const restarted = await connectHelper();

		await vi.waitFor(() =>
			expect(restarted.commands).toContainEqual(
				expect.objectContaining({
					type: "start_capture",
					source: playerApp,
				}),
			),
		);
	});

	it("does not restart a capture the host has removed", async () => {
		const helper = await hostChannelWithAppInput();
		await api("stop", { channelId: "red", streamId: "app_7" });
		await waitForHelperGone(helper);

		const restarted = await connectHelper();
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(restarted.commands).not.toContainEqual(
			expect.objectContaining({ type: "start_capture" }),
		);
	});

	it("restarts a capture shared by two channels once", async () => {
		const helper = await hostChannelWithAppInput();
		await api("channel-command", {
			action: "create",
			id: "blue",
			name: "Blue",
		});
		await api("start-capture", { channelId: "blue", source: playerApp });
		await waitForHelperGone(helper);

		const restarted = await connectHelper();
		await vi.waitFor(() =>
			expect(restarted.commands.length).toBeGreaterThan(0),
		);
		await new Promise((resolve) => setTimeout(resolve, 100));

		const starts = restarted.commands.filter(
			(command) => command.type === "start_capture",
		);
		expect(starts).toHaveLength(1);
	});
});
