// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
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

async function channelsListing() {
	const response = await fetch(
		`http://127.0.0.1:${server.state.port}/api/host/channels`,
		{ headers: { "x-control-token": TOKEN } },
	);
	return (await response.json()).channels;
}

describe("starting a capture with no helper connected", () => {
	it("reports the failure, wakes the helper and leaves the channel alone", async () => {
		const onNeedHelper = vi.fn();
		server = createAudioServer({ port: 0, controlToken: TOKEN, onNeedHelper });
		await server.ready;
		await api("channel-command", { action: "create", id: "red", name: "Red" });

		const response = await api("start-window", {
			channelId: "red",
			windowID: 5,
			windowTitle: "Mix",
			ownerPID: 7,
			ownerAppName: "Player",
		});

		expect(response.status).toBe(503);
		expect(onNeedHelper).toHaveBeenCalled();
		const [channel] = await channelsListing();
		expect(channel.streamIds).toEqual([]);
	});
});
