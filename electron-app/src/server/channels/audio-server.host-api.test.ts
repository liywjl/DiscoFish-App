import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";
import { testChannel } from "../testing/channel";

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

	it("rejects a capture stop with no streamId", async () => {
		expect(await postEmpty("/api/host/stop")).toBe(400);
	});

	it("rejects a capture start with no source", async () => {
		expect(await postEmpty("/api/host/start-capture")).toBe(400);
	});
});

function postCommand(command: object) {
	return fetch(`${base}/api/host/channel-command`, {
		method: "POST",
		headers: { ...auth, "Content-Type": "application/json" },
		body: JSON.stringify(command),
	});
}

it("tells listeners about a changed theme and its colour, and refuses an unknown one", async () => {
	server.state.channels.set("theme", testChannel("theme"));
	const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/stream-ws`);
	try {
		await once(ws, "message");
		const broadcast = new Promise<Record<string, unknown>>((resolve) => {
			ws.on("message", (data) => {
				const message = JSON.parse(data.toString());
				if (message.type === "channels") resolve(message);
			});
		});
		const change = { action: "update", id: "theme", theme: "moon" };
		expect((await postCommand(change)).status).toBe(200);
		expect((await broadcast).channels).toEqual([
			expect.objectContaining({
				name: "theme",
				theme: "moon",
			}),
		]);
		expect(
			(await postCommand({ ...change, theme: "url(https://invalid)" })).status,
		).toBe(400);
		expect((await getJson("/api/host/channels")).channels[0].theme).toBe(
			"moon",
		);
	} finally {
		ws.terminate();
		server.state.channels.clear();
	}
});

it("describes a channel's inputs to the host while their capture is pending", async () => {
	const inputs = [
		{ name: "AU Lab - Untitled", streamId: "app_11", pid: 101 },
		{ name: "AU Lab - Untitled", streamId: "app_22", pid: 202 },
	];
	server.state.channels.set("restore", { ...testChannel("restore"), inputs });

	const body = await getJson("/api/host/channels");

	expect(body.channels[0]).toMatchObject({
		inputs: ["AU Lab - Untitled", "AU Lab - Untitled"],
		streamIds: ["app_11", "app_22"],
		inputDetails: inputs,
	});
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
			message.type === "start_capture"
		) {
			helper.send(
				JSON.stringify({
					type: "answer",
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
						: { streamId: `device_99_${message.source.firstChannel}` }),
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
			sourceId: "app_11",
			streamId: "device_99_3",
			source: {
				kind: "device" as const,
				deviceUID: "interface",
				firstChannel: 3,
			},
		};
		for (const id of ["one", "two"])
			server.state.channels.set(id, { ...testChannel(id), inputs: [input] });
		expect(
			(await getJson("/api/host/channels")).channels[0].inputDetails,
		).toEqual([input]);
		expect(
			(
				await post("/api/host/start-capture", {
					channelId: "one",
					source: { ...input.source, firstChannel: 2 },
				})
			).status,
		).toBe(400);
		const started = await post("/api/host/start-capture", {
			channelId: "one",
			source: input.source,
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
		await vi.waitFor(() =>
			expect(deviceless.state.recorderConnected).toBe(true),
		);
		const response = await fetch(`http://${origin}/api/host/audio-devices`, {
			headers: auth,
		});
		expect(response.status).toBe(503);
		expect((await response.json()).error).toMatch(/macOS/);
	} finally {
		helper.close();
		await deviceless.close();
	}
});
