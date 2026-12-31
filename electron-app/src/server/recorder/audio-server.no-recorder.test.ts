// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "n".repeat(64);
let server: ServerApi;

afterEach(async () => {
	await server.close();
});

function api(path: string, body: unknown) {
	return fetch(`http://127.0.0.1:${server.state.port}/api/host/${path}`, {
		method: "POST",
		headers: { "x-control-token": TOKEN, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

it("wakes the helper and starts the capture once it connects", async () => {
	const onRecorderNeeded = vi.fn();
	server = createAudioServer({
		port: 0,
		controlToken: TOKEN,
		onRecorderNeeded,
	});
	await server.ready;
	await api("channel-command", { action: "create", id: "red", name: "Red" });

	const starting = api("start-capture", {
		channelId: "red",
		source: {
			kind: "app",
			id: 5,
			title: "Mix",
			appPid: 7,
			appName: "Player",
		},
	});
	await vi.waitFor(() => expect(onRecorderNeeded).toHaveBeenCalled());
	expect(server.state.channels.get("red")?.inputs).toEqual([]);
	const helper = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/audio-input?token=${TOKEN}`,
	);
	helper.on("message", (data) => {
		const { requestId } = JSON.parse(data.toString());
		helper.send(
			JSON.stringify({ type: "answer", requestId, streamId: "app_5" }),
		);
	});

	expect((await starting).status).toBe(200);
	expect(server.state.channels.get("red")?.inputs).toMatchObject([
		{ streamId: "app_5" },
	]);
	helper.terminate();
});
