import { HelperFrameKind } from "@discofish/protocol";
import type WebSocket from "ws";
import { createAudioRouter } from "../audio/audio-router";
import { mixSamples } from "../audio/mix/mix-samples";
import type { StreamState } from "../server-state";
import { testChannel } from "./channel";

const HEADER_BYTES = 8;
const FRAMES = 960;
const SAMPLES = FRAMES * 2;
const LISTENER = {} as WebSocket;

function appPacket(sourceId: number, level: number) {
	const packet = Buffer.alloc(HEADER_BYTES + SAMPLES * 4);
	packet.writeUInt32LE(HelperFrameKind.app, 0);
	packet.writeUInt32LE(sourceId, 4);
	for (let i = 0; i < SAMPLES; i++)
		packet.writeFloatLE(level, HEADER_BYTES + i * 4);
	return packet;
}

export function createTestRouter(
	streamIds: string[],
	onSend: (level: number) => void,
) {
	const channel = testChannel("c", streamIds);
	channel.clients.add(LISTENER);
	const streams = new Map<string, StreamState>(
		["app_1", "app_2", "app_3"].map((id) => [
			id,
			{ id, appName: id, appPid: 1 },
		]),
	);
	const router = createAudioRouter({
		streams,
		channels: new Map([["c", channel]]),
		fanout: {
			send: (_kind, _id, payload) => onSend(payload.readFloatLE(0)),
		},
		metrics: {
			audio: {
				inputSamplesClipped: 0,
				inputSamplesInvalid: 0,
				encodeErrors: 0,
			},
		} as never,
		diagnostics: { record() {} } as never,
		mix: mixSamples,
	});
	return {
		router,
		channel,
		frame: (sourceId: number, level: number) =>
			router.route(appPacket(sourceId, level)),
	};
}
