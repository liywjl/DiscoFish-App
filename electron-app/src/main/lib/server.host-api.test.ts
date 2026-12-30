import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { getChannelTheme } from "../../shared/channel-themes";
import { createAudioServer } from "./server";
import type { ServerApi } from "./server/state-types";

// Response-shape coverage for the host control API.
//
// This used to live in e2e/tests/api.spec.ts, driving the real app over HTTP.
// That stopped being possible once /api/host moved behind the per-launch
// control token: the token reaches the genuine host window over IPC and
// nowhere else, so a plain HTTP client — which is what Playwright's `request`
// fixture is — has no way to obtain one. That is the security property working
// as intended, not a gap to work around, so the shape assertions moved here
// where the server can be constructed with a known token, and the e2e file now
// asserts the gate itself.

const TOKEN = "c".repeat(64);
const PORT = 34601;
const base = `http://127.0.0.1:${PORT}`;
const auth = { "x-control-token": TOKEN };

let server: ServerApi;

beforeAll(async () => {
	server = createAudioServer({
		port: PORT,
		controlToken: TOKEN,
		deviceCapture: true,
	});
	await server.ready;
});

afterAll(async () => {
	await server.close();
});

async function getJson(path: string) {
	const res = await fetch(`${base}${path}`, { headers: auth });
	expect(res.status).toBe(200);
	return res.json();
}

describe("host control API responses", () => {
	it("GET /api/host/info returns server information", async () => {
		const body = await getJson("/api/host/info");
		expect(body).toHaveProperty("ip");
		expect(body).toHaveProperty("apiPort", PORT);
	});

	it("GET /api/host/app-meta returns app metadata", async () => {
		expect(await getJson("/api/host/app-meta")).toHaveProperty("version");
	});

	it("GET /api/host/windows returns an array of windows", async () => {
		const body = await getJson("/api/host/windows");
		expect(Array.isArray(body.windows)).toBe(true);
	});

	it("GET /api/host/apps returns an array of apps", async () => {
		const body = await getJson("/api/host/apps");
		expect(Array.isArray(body.apps)).toBe(true);
	});

	it("GET /api/host/streams returns an array of streams", async () => {
		const body = await getJson("/api/host/streams");
		expect(Array.isArray(body.streams)).toBe(true);
	});

	it("GET /api/host/channels returns channels", async () => {
		const body = await getJson("/api/host/channels");
		expect(Array.isArray(body.channels)).toBe(true);
	});

	it("GET /api/host/audio-levels returns level maps", async () => {
		const body = await getJson("/api/host/audio-levels");
		expect(body).toHaveProperty("channelLevels");
		expect(body).toHaveProperty("streamLevels");
	});

	it("GET /api/host/perf returns performance metrics", async () => {
		const body = await getJson("/api/host/perf");
		expect(body).toHaveProperty("cpu");
		expect(body).toHaveProperty("memory");
	});
});

describe("host control API request validation", () => {
	async function postEmpty(path: string) {
		const res = await fetch(`${base}${path}`, {
			method: "POST",
			headers: { ...auth, "Content-Type": "application/json" },
			body: "{}",
		});
		return res.status;
	}

	it("rejects a capture start with no pid", async () => {
		expect(await postEmpty("/api/host/start")).toBe(400);
	});

	it("rejects a capture stop with no streamId", async () => {
		expect(await postEmpty("/api/host/stop")).toBe(400);
	});

	it("rejects a window capture start with no windowID", async () => {
		expect(await postEmpty("/api/host/start-window")).toBe(400);
	});

	it("rejects a window capture stop with no streamId", async () => {
		expect(await postEmpty("/api/host/stop-window")).toBe(400);
	});
});

it("broadcasts channel colours and preserves them for older host updates", async () => {
	const channel = {
		id: "colour",
		name: "Blue room",
		color: "#3b82f6",
		inputs: [],
		streamIds: [],
	};
	async function postChannel(value: object) {
		return fetch(`${base}/api/host/channels`, {
			method: "POST",
			headers: { ...auth, "Content-Type": "application/json" },
			body: JSON.stringify({ channels: [value] }),
		});
	}
	const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/stream-ws`);
	const initialSnapshot = once(ws, "message");
	try {
		const [initial] = await initialSnapshot;
		expect(JSON.parse(initial.toString())).toMatchObject({
			type: "streams",
			channels: [],
		});
		const broadcast = new Promise<Record<string, unknown>>((resolve) => {
			ws.once("message", (data) => resolve(JSON.parse(data.toString())));
		});
		expect((await postChannel(channel)).status).toBe(200);
		expect((await broadcast).channels).toEqual([
			expect.objectContaining(channel),
		]);
		const legacy = {
			id: channel.id,
			name: channel.name,
			inputs: [],
			streamIds: [],
		};
		expect((await postChannel(legacy)).status).toBe(200);
		expect((await getJson("/api/host/channels")).channels[0].color).toBe(
			channel.color,
		);
		expect(
			(await postChannel({ ...channel, color: "url(https://invalid)" })).status,
		).toBe(400);
		expect(server.state.channels.get(channel.id)?.color).toBe(channel.color);
	} finally {
		ws.terminate();
		server.state.channels.clear();
	}
});

it("broadcasts themes, preserves omitted themes, rejects unknown IDs, and clears themes explicitly", async () => {
	const channel = { id: "theme", name: "My mix", inputs: [], streamIds: [] };
	const post = (update: object) =>
		fetch(`${base}/api/host/channels`, {
			method: "POST",
			headers: { ...auth, "Content-Type": "application/json" },
			body: JSON.stringify({ channels: [{ ...channel, ...update }] }),
		});
	const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/stream-ws`);
	const initialSnapshot = once(ws, "message");
	try {
		const [initial] = await initialSnapshot;
		expect(JSON.parse(initial.toString())).toMatchObject({
			type: "streams",
			channels: [],
		});
		const broadcast = new Promise<Record<string, unknown>>((resolve) => {
			ws.on("message", (data) => {
				const message = JSON.parse(data.toString());
				if (message.type === "streams") resolve(message);
			});
		});
		expect((await post({ theme: "jelly", color: "#3b82f6" })).status).toBe(200);
		expect((await broadcast).channels).toEqual([
			expect.objectContaining({
				name: "My mix",
				theme: "jelly",
				color: getChannelTheme("jelly")?.ink,
			}),
		]);
		expect((await post({})).status).toBe(200);
		expect((await getJson("/api/host/channels")).channels[0]).toMatchObject({
			theme: "jelly",
			color: getChannelTheme("jelly")?.ink,
		});
		for (const theme of ["unknown", "url(https://invalid)", 7, {}]) {
			expect((await post({ theme })).status).toBe(400);
		}
		expect(server.state.channels.get("theme")?.theme).toBe("jelly");
		expect((await post({ theme: null, color: "#22c55e" })).status).toBe(200);
		expect((await getJson("/api/host/channels")).channels[0]).toMatchObject({
			name: "My mix",
			color: "#22c55e",
		});
		expect(server.state.channels.get("theme")?.theme).toBeNull();
		await fetch(`${base}/api/host/channel-command`, {
			method: "POST",
			headers: { ...auth, "content-type": "application/json" },
			body: JSON.stringify({ action: "initialize" }),
		});
		expect(server.state.channels.get("theme")?.theme).toBeNull();
	} finally {
		ws.terminate();
		server.state.channels.clear();
	}
});

it("retains source identities for refresh even while capture is pending", async () => {
	const inputDetails = [
		{ name: "AU Lab - Untitled", streamId: "window_11", pid: 101 },
		{ name: "AU Lab - Untitled", streamId: "window_22", pid: 202 },
	];
	const channel = {
		id: "restore",
		name: "Music",
		inputs: inputDetails.map((input) => input.name),
		streamIds: inputDetails.map((input) => input.streamId),
		inputDetails,
	};
	const res = await fetch(`${base}/api/host/channels`, {
		method: "POST",
		headers: { ...auth, "Content-Type": "application/json" },
		body: JSON.stringify({ channels: [channel] }),
	});
	expect(res.status).toBe(200);
	const body = await getJson("/api/host/channels");
	expect(body.channels[0]).toMatchObject(channel);
	server.state.channels.clear();
});

it("discovers device pairs, preserves routing, and stops shared capture only after the last channel", async () => {
	const helper = new WebSocket(
		`ws://127.0.0.1:${PORT}/api/audio-input?token=${TOKEN}`,
	);
	const stops: string[] = [];
	helper.on("message", (raw) => {
		const message = JSON.parse(raw.toString());
		if (message.type === "stop_capture") stops.push(message.streamId);
		if (
			message.type === "list_audio_devices" ||
			message.type === "start_device_capture"
		) {
			helper.send(
				JSON.stringify({
					type: "device_response",
					requestId: message.requestId,
					...(message.type === "list_audio_devices"
						? {
								devices: [
									{
										id: 99,
										uid: "interface",
										name: "Interface",
										channelCount: 8,
									},
								],
							}
						: { streamId: `device_99_${message.firstChannel}` }),
				}),
			);
		}
	});
	await new Promise<void>((resolve, reject) => {
		helper.once("open", resolve);
		helper.once("error", reject);
	});
	const post = (path: string, body: unknown) =>
		fetch(`${base}${path}`, {
			method: "POST",
			headers: { ...auth, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	try {
		expect(
			(await getJson("/api/host/audio-devices")).devices[0].channelCount,
		).toBe(8);
		const input = {
			name: "Interface · 3–4",
			pid: 1,
			sourceId: "window_11",
			streamId: "device_99_3",
			deviceCapture: { deviceUID: "interface", firstChannel: 3 },
		};
		await post("/api/host/channels", {
			channels: ["one", "two"].map((id) => ({
				id,
				name: id,
				inputs: [input.name],
				inputDetails: [input],
				streamIds: [input.streamId],
			})),
		});
		expect(
			(await getJson("/api/host/channels")).channels[0].inputDetails,
		).toEqual([input]);
		expect(
			(
				await post("/api/host/start-device", {
					channelId: "one",
					deviceUID: "interface",
					firstChannel: 2,
				})
			).status,
		).toBe(400);
		const started = await post("/api/host/start-device", {
			channelId: "one",
			deviceUID: "interface",
			firstChannel: 3,
		});
		expect(await started.json()).toEqual({ streamId: input.streamId });
		await post("/api/host/stop", {
			channelId: "one",
			streamId: input.streamId,
		});
		expect(stops).toEqual([]);
		await post("/api/host/stop", {
			channelId: "two",
			streamId: input.streamId,
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(stops).toEqual([input.streamId]);
	} finally {
		helper.close();
		await new Promise((resolve) => helper.once("close", resolve));
		server.state.channels.clear();
	}
});

it("refuses device requests when the capture backend cannot capture devices", async () => {
	const deviceless = createAudioServer({ port: 0, controlToken: TOKEN });
	await deviceless.ready;
	const origin = `127.0.0.1:${deviceless.state.port}`;
	const helper = new WebSocket(`ws://${origin}/api/audio-input?token=${TOKEN}`);
	try {
		await once(helper, "open");
		await vi.waitFor(() => expect(deviceless.state.helperConnected).toBe(true));
		const response = await fetch(`http://${origin}/api/host/audio-devices`, {
			headers: auth,
		});
		expect(response.status).toBe(503);
		expect((await response.json()).error).toMatch(/unavailable/);
	} finally {
		helper.close();
		await deviceless.close();
	}
});
