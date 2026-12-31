// @vitest-environment node
import { once } from "node:events";
import net from "node:net";
import { HelperFrameKind } from "@discofish/protocol";
import { OpusDecoder } from "opus-decoder";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { unpackOpusFrames } from "../../shared/opus-frames";
import { decodeTimelineAudioPacket } from "../../shared/timeline-protocol";
import { createAudioServer } from "./server";
import * as frequencyAnalysis from "./server/audio-fft";
import { TimelineOpusEncoder } from "./server/opus-encoder";
import type { ServerApi } from "./server/state-types";

const TOKEN = "opus-metrics-test";
let server: ServerApi;
let helper: WebSocket;
let port: number;
const sockets: WebSocket[] = [];

beforeEach(async () => {
	const reservation = net.createServer();
	reservation.listen(0, "127.0.0.1");
	await once(reservation, "listening");
	port = (reservation.address() as net.AddressInfo).port;
	await new Promise<void>((resolve) => reservation.close(() => resolve()));
	server = createAudioServer({ port, controlToken: TOKEN });
	await server.ready;
	helper = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=${TOKEN}`,
	);
	await once(helper, "open");
	helper.send(
		JSON.stringify({
			type: "register_stream",
			streamId: "window_1",
			appPid: 1,
			appName: "Fixture",
		}),
	);
	await vi.waitFor(() =>
		expect(server.state.streams.has("window_1")).toBe(true),
	);
});

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	helper?.terminate();
	await server?.close();
	vi.restoreAllMocks();
});

async function updateChannels(ids: string[], streamIds = ["window_1"]) {
	const response = await fetch(`http://127.0.0.1:${port}/api/host/channels`, {
		method: "POST",
		headers: { "x-control-token": TOKEN, "Content-Type": "application/json" },
		body: JSON.stringify({
			channels: ids.map((id) => ({
				id,
				name: id,
				inputs: streamIds,
				streamIds,
			})),
		}),
	});
	expect(response.status).toBe(200);
}

async function connectListener() {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/api/stream-ws`);
	sockets.push(socket);
	await once(socket, "open");
	return socket;
}

async function subscribe(socket: WebSocket, channelId: string, opus = true) {
	const subscribed = new Promise<string>((resolve) => {
		function onMessage(data: WebSocket.RawData, binary: boolean) {
			if (binary) return;
			const message = JSON.parse(data.toString());
			if (message.type !== "subscribed") return;
			socket.off("message", onMessage);
			resolve(message.codec);
		}
		socket.on("message", onMessage);
	});
	socket.send(
		JSON.stringify({
			type: "subscribe",
			channelId,
			codecs: opus ? ["opus", "pcm"] : undefined,
		}),
	);
	expect(await subscribed).toBe(opus ? "opus" : "pcm");
}

function nextAudio(socket: WebSocket) {
	return new Promise<ReturnType<typeof decodeTimelineAudioPacket>>(
		(resolve) => {
			function onMessage(data: WebSocket.RawData, binary: boolean) {
				if (!binary || !Buffer.isBuffer(data)) return;
				socket.off("message", onMessage);
				resolve(decodeTimelineAudioPacket(data));
			}
			socket.on("message", onMessage);
		},
	);
}

async function sendAudio(listeners: WebSocket[]) {
	const arrivals = listeners.map(nextAudio);
	const packet = Buffer.alloc(8 + 960 * 2 * Float32Array.BYTES_PER_ELEMENT);
	packet.writeUInt32LE(HelperFrameKind.window, 0);
	packet.writeUInt32LE(1, 4);
	helper.send(packet);
	return Promise.all(arrivals);
}

async function readMetrics() {
	const response = await fetch(`http://127.0.0.1:${port}/api/host/perf`, {
		headers: { "x-control-token": TOKEN },
	});
	expect(response.status).toBe(200);
	return response.json();
}

it("measures one actual encode per timeline and reports the rolling maximum", async () => {
	await updateChannels(["music"]);
	const opusListeners = await Promise.all([
		connectListener(),
		connectListener(),
	]);
	const pcmListener = await connectListener();
	for (const listener of opusListeners) await subscribe(listener, "music");
	await subscribe(pcmListener, "music", false);

	let clock = 0;
	const durations = [20, 5];
	vi.spyOn(performance, "now").mockImplementation(() => clock);
	const encode = vi
		.spyOn(TimelineOpusEncoder.prototype, "encodePacket")
		.mockImplementation(() => {
			clock += durations.shift() ?? 0;
			return Buffer.from([1, 0, 128]);
		});
	for (let index = 0; index < 2; index++) {
		const packets = await sendAudio([...opusListeners, pcmListener]);
		expect(packets.map((packet) => packet?.metadata.codec ?? "pcm")).toEqual([
			"opus",
			"opus",
			"pcm",
		]);
	}
	expect(encode).toHaveBeenCalledTimes(2);
	expect((await readMetrics()).audioQuality).toMatchObject({
		framesEncoded: 2,
		averageEncodeTimeMs: 12.5,
		maxEncodeTimeMs: 20,
	});
});

it("does not report PCM forwarding as Opus encoding", async () => {
	await updateChannels(["music"]);
	const listener = await connectListener();
	await subscribe(listener, "music", false);
	const encode = vi.spyOn(TimelineOpusEncoder.prototype, "encodePacket");
	await sendAudio([listener]);
	expect(encode).not.toHaveBeenCalled();
	expect((await readMetrics()).audioQuality).toMatchObject({
		framesEncoded: 0,
		averageEncodeTimeMs: 0,
		maxEncodeTimeMs: 0,
	});
});

it("releases deleted channel encoders and retains encoders for unchanged channels", async () => {
	const listener = await connectListener();
	const destroy = vi.spyOn(TimelineOpusEncoder.prototype, "destroy");
	for (let index = 0; index < 3; index++) {
		const id = `music-${index}`;
		await updateChannels([id]);
		await subscribe(listener, id);
		await sendAudio([listener]);
		await updateChannels([id]);
		expect(destroy).toHaveBeenCalledTimes(index);
		await updateChannels([]);
		expect(destroy).toHaveBeenCalledTimes(index + 1);
		expect((await readMetrics()).resources.timelineCounters).toBe(0);
	}
});

it("forwards audio without FFT work until meters are read and releases meters on disconnect", async () => {
	await updateChannels(["music"]);
	const listener = await connectListener();
	await subscribe(listener, "music", false);
	const analyze = vi.spyOn(frequencyAnalysis, "computeFrequencyBands");
	for (let i = 0; i < 3; i++) {
		const [packet] = await sendAudio([listener]);
		expect(packet?.metadata.firstFrameIndex).toBe(i * 960);
		expect(packet?.metadata.frameCount).toBe(960);
	}
	expect(analyze).not.toHaveBeenCalled();
	const response = await fetch(
		`http://127.0.0.1:${port}/api/host/audio-levels`,
		{
			headers: { "x-control-token": TOKEN },
		},
	);
	expect(await response.json()).toMatchObject({
		streamLevels: { window_1: 0 },
		streamFrequencyBands: { window_1: [0, 0, 0, 0, 0, 0] },
	});
	expect(analyze).toHaveBeenCalledOnce();
	const closed = once(helper, "close");
	helper.close();
	await closed;
	await vi.waitFor(() => expect(server.state.helperConnected).toBe(false));
	expect((await readMetrics()).resources).toMatchObject({
		audioLevelStreams: 0,
	});
});

it("delivers 20 ms mixed packets to existing Opus and legacy PCM listeners", async () => {
	helper.send(
		JSON.stringify({
			type: "register_stream",
			streamId: "window_2",
			appPid: 2,
			appName: "Second",
		}),
	);
	await vi.waitFor(() =>
		expect(server.state.streams.has("window_2")).toBe(true),
	);
	await updateChannels(["mix"], ["window_1", "window_2"]);
	const opus = await connectListener();
	const pcm = await connectListener();
	await subscribe(opus, "mix");
	await subscribe(pcm, "mix", false);
	const decoder = new OpusDecoder({ sampleRate: 48000, channels: 2 });
	await decoder.ready;
	try {
		for (let index = 0; index < 3; index++) {
			const arrivals = [nextAudio(opus), nextAudio(pcm)];
			for (let fragment = 0; fragment < 2; fragment++) {
				for (const stream of [1, 2]) {
					const packet = Buffer.alloc(8 + 960 * 4);
					packet.writeUInt32LE(HelperFrameKind.window, 0);
					packet.writeUInt32LE(stream, 4);
					helper.send(packet);
				}
			}
			const [encoded, legacy] = await Promise.all(arrivals);
			for (const packet of [encoded, legacy]) {
				expect(packet?.metadata.frameCount).toBe(960);
				expect(packet?.metadata.firstFrameIndex).toBe(index * 960);
			}
			expect(legacy?.audioData.byteLength).toBe(1920 * 4);
			if (!encoded) throw new Error("Opus listener received no audio");
			const decoded = decoder.decodeFrames(unpackOpusFrames(encoded.audioData));
			expect(decoded.errors).toEqual([]);
			expect(decoded.samplesDecoded).toBe(960);
		}
	} finally {
		decoder.free();
	}
});
