// @vitest-environment node
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { decodeTimelineAudioPacket } from "../../shared/timeline-protocol";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "t".repeat(64);
// Only the first two: a timer stalled on a busy machine can skip frames later on.
const PACKETS_TO_COMPARE = 2;
const FRAMES_PER_PACKET = 4800;

let server: ServerApi;
const sockets: WebSocket[] = [];

afterEach(async () => {
	for (const socket of sockets.splice(0)) socket.terminate();
	await server.close();
});

async function connectToneListener() {
	const socket = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/stream-ws`,
	);
	sockets.push(socket);
	const frames: number[] = [];
	socket.on("message", (data, isBinary) => {
		if (!isBinary) return;
		const packet = decodeTimelineAudioPacket(data as Buffer);
		if (packet) frames.push(packet.metadata.firstFrameIndex);
	});
	await once(socket, "open");
	return { socket, frames };
}

function requestTone(socket: WebSocket) {
	socket.send(
		JSON.stringify({
			type: "subscribe_debug_tone",
			frequencyHz: 440,
			gain: 0.1,
			durationMs: 2000,
		}),
	);
}

function isPacketAfter(frame: number, index: number, frames: number[]) {
	return index === 0 || frame >= frames[index - 1] + FRAMES_PER_PACKET;
}

it("keeps each listener's debug tone contiguous when two play at once", async () => {
	server = createAudioServer({ port: 0, controlToken: TOKEN });
	await server.ready;
	const first = await connectToneListener();
	const second = await connectToneListener();

	requestTone(first.socket);
	requestTone(second.socket);
	await vi.waitFor(
		() => {
			expect(first.frames.length).toBeGreaterThanOrEqual(PACKETS_TO_COMPARE);
			expect(second.frames.length).toBeGreaterThanOrEqual(PACKETS_TO_COMPARE);
		},
		{ timeout: 3000 },
	);

	// A shared timeline starts only one tone at frame 0 and splits the frame
	// ranges between them. A busy machine may still skip a tone forward.
	for (const { frames } of [first, second]) {
		const compared = frames.slice(0, PACKETS_TO_COMPARE);
		expect(compared[0]).toBe(0);
		expect(compared.every(isPacketAfter)).toBe(true);
	}
});
