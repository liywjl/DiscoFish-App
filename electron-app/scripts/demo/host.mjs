import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { HelperFrameKind } from "@discofish/protocol";
import WebSocket from "ws";
import { renderLoop, SAMPLE_RATE } from "./music.mjs";
import { TRACKS } from "./tracks.mjs";

const require = createRequire(import.meta.url);
const { createAudioServer } = require("../../dist/main/main/lib/server");
const { getChannelTheme } = require("../../dist/main/shared/channel-themes");
const { DEFAULT_HOST_PORT } = require("../../dist/main/shared/ports");

const FRAMES_PER_PACKET = SAMPLE_RATE / 50;
const FEED_INTERVAL_MS = 10;
const HEADER_BYTES = 8;
const BYTES_PER_SAMPLE = 4;
const BYTES_PER_STEREO_FRAME = 2 * BYTES_PER_SAMPLE;
const GUESTS_PER_CHANNEL = 12;

const localSocket = (path) =>
	new WebSocket(`ws://127.0.0.1:${DEFAULT_HOST_PORT}${path}`);

async function startServer(controlToken) {
	const server = createAudioServer({ port: DEFAULT_HOST_PORT, controlToken });
	try {
		await server.ready;
	} catch (cause) {
		throw new Error(
			`Port ${DEFAULT_HOST_PORT} is busy. Quit DiscoFish and try again.`,
			{ cause },
		);
	}
	return server;
}

async function showAnimatedThemes(controlToken) {
	await fetch(
		`http://127.0.0.1:${DEFAULT_HOST_PORT}/api/host/listener-settings`,
		{
			method: "POST",
			headers: {
				"content-type": "application/json",
				"x-control-token": controlToken,
			},
			body: JSON.stringify({ animatedThemes: true }),
		},
	);
}

function addChannel(server, capture, { name, theme }, index) {
	const appPid = index + 1;
	const streamId = `window_${appPid}`;
	capture.send(
		JSON.stringify({
			type: "register_stream",
			streamId,
			appPid,
			appName: "Demo music",
		}),
	);
	server.state.channels.set(name, {
		id: name,
		name,
		theme,
		color: getChannelTheme(theme).ink,
		inputs: ["Demo music"],
		streamIds: [streamId],
		clients: new Set(),
	});
}

function joinAsGuest(channelId) {
	const guest = localSocket("/api/stream-ws");
	guest.once("open", () =>
		guest.send(JSON.stringify({ type: "subscribe", channelId })),
	);
}

function encodePacket(appPid, loop, firstFrame) {
	const packet = Buffer.alloc(
		HEADER_BYTES + FRAMES_PER_PACKET * BYTES_PER_STEREO_FRAME,
	);
	packet.writeUInt32LE(HelperFrameKind.window, 0);
	packet.writeUInt32LE(appPid, 4);
	for (let frame = 0; frame < FRAMES_PER_PACKET; frame++) {
		const sample = loop[(firstFrame + frame) % loop.length];
		const offset = HEADER_BYTES + frame * BYTES_PER_STEREO_FRAME;
		packet.writeFloatLE(sample, offset);
		packet.writeFloatLE(sample, offset + BYTES_PER_SAMPLE);
	}
	return packet;
}

function playMusic(capture) {
	const loops = TRACKS.map(renderLoop);
	const startedAt = performance.now();
	let sentFrames = 0;

	setInterval(() => {
		const elapsedSeconds = (performance.now() - startedAt) / 1000;
		while (sentFrames < elapsedSeconds * SAMPLE_RATE) {
			for (const [index, loop] of loops.entries()) {
				capture.send(encodePacket(index + 1, loop, sentFrames));
			}
			sentFrames += FRAMES_PER_PACKET;
		}
	}, FEED_INTERVAL_MS);
}

export async function startDemoHost() {
	const controlToken = randomBytes(32).toString("hex");
	const server = await startServer(controlToken);
	await showAnimatedThemes(controlToken);

	const capture = localSocket(`/api/audio-input?token=${controlToken}`);
	await once(capture, "open");
	for (const [index, track] of TRACKS.entries()) {
		addChannel(server, capture, track, index);
	}
	playMusic(capture);

	for (const { name } of TRACKS) {
		for (let guest = 0; guest < GUESTS_PER_CHANNEL; guest++) joinAsGuest(name);
	}
}
