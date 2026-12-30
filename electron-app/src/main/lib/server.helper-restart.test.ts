// @vitest-environment node
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

const TOKEN = "h".repeat(64);
type Command = Record<string, unknown>;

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
	socket.on("message", (raw) => commands.push(JSON.parse(raw.toString())));
	await once(socket, "open");
	return { socket, commands };
}

async function hostChannelWithWindowInput() {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	await api("channels", {
		channels: [{ id: "red", name: "Red", inputs: [], streamIds: [] }],
	});
	const helper = await connectHelper();
	await api("start-window", {
		windowID: 7,
		windowTitle: "Mix - Part 1",
		ownerPID: 42,
		ownerAppName: "Player",
		channelId: "red",
	});
	return helper;
}

function waitForHelperGone(helper: { socket: WebSocket }) {
	helper.socket.terminate();
	return vi.waitFor(() => expect(server.state.helperConnected).toBe(false));
}

describe("capture helper restart", () => {
	it("restarts the captures its channels still list", async () => {
		const helper = await hostChannelWithWindowInput();
		await waitForHelperGone(helper);

		const restarted = await connectHelper();

		await vi.waitFor(() =>
			expect(restarted.commands).toContainEqual(
				expect.objectContaining({
					type: "start_window_capture",
					windowID: 7,
					ownerPID: 42,
					ownerAppName: "Player",
					windowTitle: "Mix - Part 1",
				}),
			),
		);
	});

	it("does not restart a capture the host has removed", async () => {
		const helper = await hostChannelWithWindowInput();
		await api("stop", { channelId: "red", streamId: "window_7" });
		await waitForHelperGone(helper);

		const restarted = await connectHelper();
		await new Promise((resolve) => setTimeout(resolve, 100));

		expect(restarted.commands).not.toContainEqual(
			expect.objectContaining({ type: "start_window_capture" }),
		);
	});

	it("restarts a capture shared by two channels once", async () => {
		const helper = await hostChannelWithWindowInput();
		await api("channels", {
			channels: [
				{
					id: "red",
					name: "Red",
					inputs: ["Player - Mix - Part 1"],
					streamIds: ["window_7"],
					inputDetails: [
						{ streamId: "window_7", name: "Player - Mix - Part 1", pid: 42 },
					],
				},
				{
					id: "blue",
					name: "Blue",
					inputs: ["Player - Mix - Part 1"],
					streamIds: ["window_7"],
					inputDetails: [
						{ streamId: "window_7", name: "Player - Mix - Part 1", pid: 42 },
					],
				},
			],
		});
		await waitForHelperGone(helper);

		const restarted = await connectHelper();
		await vi.waitFor(() =>
			expect(restarted.commands.length).toBeGreaterThan(0),
		);
		await new Promise((resolve) => setTimeout(resolve, 100));

		const starts = restarted.commands.filter(
			(command) => command.type === "start_window_capture",
		);
		expect(starts).toHaveLength(1);
	});
});
