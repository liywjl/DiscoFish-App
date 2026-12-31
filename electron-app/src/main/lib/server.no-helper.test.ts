// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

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
	const onNeedHelper = vi.fn();
	server = createAudioServer({ port: 0, controlToken: TOKEN, onNeedHelper });
	await server.ready;
	await api("channel-command", { action: "create", id: "red", name: "Red" });

	const starting = api("start-capture", {
		channelId: "red",
		source: {
			kind: "window",
			windowID: 5,
			title: "Mix",
			ownerPID: 7,
			ownerAppName: "Player",
		},
	});
	await vi.waitFor(() => expect(onNeedHelper).toHaveBeenCalled());
	expect(server.state.channels.get("red")?.streamIds).toEqual([]);
	const helper = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/audio-input?token=${TOKEN}`,
	);
	helper.on("message", (data) => {
		const { requestId } = JSON.parse(data.toString());
		helper.send(
			JSON.stringify({ type: "answer", requestId, streamId: "window_5" }),
		);
	});

	expect((await starting).status).toBe(200);
	expect(server.state.channels.get("red")?.streamIds).toEqual(["window_5"]);
	helper.terminate();
});
