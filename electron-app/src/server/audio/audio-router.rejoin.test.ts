import { HelperFrameKind } from "@discofish/protocol";
import { describe, expect, it, vi } from "vitest";
import { ChannelMap, StreamChannelIndex } from "../channels/channel-map";
import type { ChannelState, StreamState } from "../server-state";
import { createAudioRouter } from "./audio-router";
import { mixSamples } from "./mix/mix-samples";

const HEADER = 8;
const FRAMES = 960;

function packet(id: number, level: number) {
	const b = Buffer.alloc(HEADER + FRAMES * 8);
	b.writeUInt32LE(HelperFrameKind.app, 0);
	b.writeUInt32LE(id, 4);
	for (let i = 0; i < FRAMES * 2; i++) b.writeFloatLE(level, HEADER + i * 4);
	return b;
}

describe("an input left in a channel when its partner leaves", () => {
	it("plays nothing it captured before the mix ended", async () => {
		vi.useFakeTimers();
		const channels = new ChannelMap();
		const channel = {
			id: "c",
			name: "c",
			inputs: [],
			streamIds: ["app_1", "app_2"],
			clients: new Set([{}]),
		} as unknown as ChannelState;
		channels.set("c", channel);
		const streams = new Map([
			["app_1", { clients: new Set() }],
			["app_2", { clients: new Set() }],
		]) as unknown as Map<string, StreamState>;
		const sent: number[] = [];
		const router = createAudioRouter({
			streams,
			channelIndex: new StreamChannelIndex(() => channels),
			fanout: {
				send: (_key, _id, payload) => sent.push(payload.readFloatLE(0)),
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
		const frame = (id: number, level: number) => {
			const b = packet(id, level);
			b.writeUInt32LE(HelperFrameKind.app, 0);
			router.route(b);
		};

		// Input 1's packets wait for input 2's, which is running behind.
		frame(2, 0);
		frame(1, 0.11);
		frame(1, 0.22);
		// Input 2 leaves.
		channel.streamIds = ["app_1"];
		channels.markInputsChanged();
		router.pruneMixers(channels);
		sent.length = 0;
		// Minutes pass on the single-input path.
		vi.advanceTimersByTime(300000);
		frame(1, 0.33);
		// Input 2 comes back.
		channel.streamIds = ["app_1", "app_2"];
		channels.markInputsChanged();
		router.pruneMixers(channels);
		sent.length = 0;
		frame(1, 0.44);
		const first = sent.map((v) => +v.toFixed(2));
		vi.useRealTimers();
		expect(first).toEqual([0.44]);
	});
});
