// @vitest-environment node
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "./server";

const token = "p".repeat(64);
let server: ReturnType<typeof createAudioServer>;
let helper: WebSocket | undefined;
afterEach(async () => {
	helper?.terminate();
	helper = undefined;
	await server?.close();
});

async function setup(supported = true) {
	const net = await import("node:net");
	const probe = net.createServer();
	probe.listen(0, "127.0.0.1");
	await once(probe, "listening");
	const port = (probe.address() as AddressInfo).port;
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	server = createAudioServer({
		port,
		controlToken: token,
		macosPermissions: supported,
		platform: "darwin",
	});
	const base = `http://127.0.0.1:${port}`;
	const call = (path: string, body?: object) =>
		fetch(`${base}/api/host/${path}`, {
			headers: { "x-control-token": token, "content-type": "application/json" },
			method: body ? "POST" : "GET",
			body: body ? JSON.stringify(body) : undefined,
		});
	return { base, port, call };
}

function connectHelper(port: number) {
	const socket = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=${token}`,
	);
	helper = socket;
	return socket;
}

describe("macOS permission host API", () => {
	it("lists microphones passively, handles denial, and shares independent capture safely", async () => {
		const { base, port, call } = await setup();
		let granted = false;
		const commands: Array<Record<string, unknown>> = [];
		const socket = connectHelper(port);
		socket.on("message", (raw) => {
			const message = JSON.parse(raw.toString());
			commands.push(message);
			let reply: Record<string, unknown> | undefined;
			if (message.type === "list_microphones")
				reply = {
					devices: [{ id: 7, uid: "usb", name: "Mic", channelCount: 2 }],
					permission: "not-determined",
					activeStreamIds: [],
				};
			if (message.type === "start_capture") {
				reply = granted
					? { streamId: `microphone_7_${message.source.channel}` }
					: {
							code: "microphone_permission_missing",
							error: "Enable microphone access.",
						};
			}
			if (reply)
				socket.send(
					JSON.stringify({
						type: "answer",
						requestId: message.requestId,
						...reply,
					}),
				);
		});
		await once(socket, "open");
		expect((await fetch(`${base}/api/host/microphones`)).status).toBe(403);
		expect(
			(await fetch(`${base}/api/host/start-capture`, { method: "POST" }))
				.status,
		).toBe(403);
		expect(await (await call("microphones")).json()).toMatchObject({
			supported: true,
			permission: "not-determined",
			devices: [{ uid: "usb" }],
		});
		expect(commands.map((command) => command.type)).toEqual([
			"list_microphones",
		]);
		for (const id of ["one", "two"])
			server.state.channels.set(id, {
				id,
				name: id,
				inputs: [],
				streamIds: [],
				clients: new Set(),
			});
		const microphone = { kind: "microphone", deviceUID: "usb", channel: 1 };
		const start = { channelId: "one", source: microphone };
		expect(
			(
				await call("start-capture", {
					...start,
					source: { ...microphone, channel: 0 },
				})
			).status,
		).toBe(400);
		expect((await call("start-capture", start)).status).toBe(403);
		expect(server.state.channels.get("one")?.streamIds).toEqual([]);
		granted = true;
		expect(await (await call("start-capture", start)).json()).toEqual({
			streamId: "microphone_7_1",
		});
		await call("start-capture", {
			...start,
			source: { ...microphone, channel: 2 },
		});
		await call("start-capture", { ...start, channelId: "two" });
		expect(server.state.channels.get("one")?.streamIds).toEqual([
			"microphone_7_1",
			"microphone_7_2",
		]);
		const input = {
			name: "Mic",
			pid: 0,
			streamId: "microphone_7_1",
			sourceId: "microphone:usb:1",
			source: microphone,
		};
		await call("channels", {
			channels: ["one", "two"].map((id) => ({
				id,
				name: id,
				inputs: ["Mic"],
				streamIds: [input.streamId],
				inputDetails: [input],
			})),
		});
		expect(
			(await (await call("channels")).json()).channels[0].inputDetails,
		).toEqual([input]);
		commands.length = 0;
		await call("stop", { channelId: "one", streamId: input.streamId });
		expect(
			commands.filter((command) => command.type === "stop_capture"),
		).toEqual([]);
		await call("stop", { channelId: "two", streamId: input.streamId });
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(
			commands.filter((command) => command.type === "stop_capture"),
		).toEqual([{ type: "stop_capture", streamId: input.streamId }]);
	});
	it("keeps checks passive, denies failed capture, and recovers after permission changes", async () => {
		const { port, call } = await setup();
		let granted = false;
		const commands: string[] = [];
		const socket = connectHelper(port);
		socket.on("message", (data) => {
			const msg = JSON.parse(data.toString());
			commands.push(msg.type);
			if (
				msg.type === "permission_status" ||
				msg.type === "request_permission"
			) {
				socket.send(
					JSON.stringify({
						type: "answer",
						requestId: msg.requestId,
						recording: granted ? "granted" : "missing",
					}),
				);
			} else if (msg.type === "start_capture") {
				socket.send(
					JSON.stringify(
						granted
							? {
									type: "answer",
									requestId: msg.requestId,
									streamId: "window_7",
								}
							: {
									requestId: msg.requestId,
									type: "answer",
									code: "recording_permission_missing",
									error: "Enable recording access.",
								},
					),
				);
			}
		});
		await once(socket, "open");
		expect(await (await call("permissions")).json()).toEqual({
			supported: true,
			recording: "missing",
		});
		expect(commands).toEqual(["permission_status"]);
		server.state.channels.set("ch", {
			id: "ch",
			name: "Music",
			inputs: [],
			streamIds: [],
			clients: new Set(),
		});
		const body = {
			channelId: "ch",
			source: {
				kind: "window",
				windowID: 7,
				title: "Mix",
				ownerPID: 8,
				ownerAppName: "Player",
			},
		};
		expect((await call("start-capture", body)).status).toBe(403);
		expect(server.state.channels.get("ch")?.streamIds).toEqual([]);
		await call("permissions/request", {});
		expect(
			commands.filter((type) => type === "request_permission"),
		).toHaveLength(1);
		granted = true;
		expect(await (await call("permissions")).json()).toHaveProperty(
			"recording",
			"granted",
		);
		expect((await call("start-capture", body)).status).toBe(200);
		expect(server.state.channels.get("ch")?.streamIds).toEqual(["window_7"]);
	});

	it("rejects unauthenticated permission requests and skips macOS setup elsewhere", async () => {
		const { base, call } = await setup(false);
		expect(
			(await fetch(`${base}/api/host/permissions/request`, { method: "POST" }))
				.status,
		).toBe(403);
		expect(await (await call("permissions")).json()).toEqual({
			supported: false,
			recording: "not-required",
		});
	});
});
