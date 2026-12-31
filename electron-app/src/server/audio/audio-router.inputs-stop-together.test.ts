import { HelperFrameKind } from "@discofish/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { ChannelMap, StreamChannelIndex } from "../channels/channel-map";
import type { ChannelState, StreamState } from "../server-state";
import { createAudioRouter } from "./audio-router";
import { mixSamples } from "./mix/mix-samples";

const HEADER = 8;
const FRAMES = 960;
const PACKET_MS = 20;
const STALE_MS = 200;

afterEach(() => {
	vi.useRealTimers();
});

function createThreeInputChannel() {
	const streamIds = ["app_1", "app_2", "app_3"];
	const channels = new ChannelMap();
	channels.set("c", {
		id: "c",
		name: "c",
		inputs: [],
		streamIds,
		clients: new Set([{}]),
	} as unknown as ChannelState);
	const streams = new Map(
		streamIds.map((id) => [id, { clients: new Set() }]),
	) as unknown as Map<string, StreamState>;
	const sentAt: number[] = [];
	const router = createAudioRouter({
		streams,
		channelIndex: new StreamChannelIndex(() => channels),
		fanout: { send: () => sentAt.push(Date.now()) },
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
	const frame = (id: number) => {
		const b = Buffer.alloc(HEADER + FRAMES * 8);
		b.writeUInt32LE(HelperFrameKind.app, 0);
		b.writeUInt32LE(id, 4);
		b.fill(0.1, HEADER);
		router.route(b);
	};
	return { sentAt, frame };
}

it("sends a continuing input's waiting audio at once when two other inputs stop together", () => {
	vi.useFakeTimers();
	const { sentAt, frame } = createThreeInputChannel();
	for (let i = 0; i < 50; i++) {
		frame(1);
		frame(2);
		frame(3);
		vi.advanceTimersByTime(PACKET_MS);
	}
	// A paused player's recorder goes quiet at the moment another player in the
	// channel closes its stream between tracks. That player's last period
	// leaves a packet over.
	const stoppedAt = Date.now();
	frame(1);
	frame(2);
	vi.advanceTimersByTime(5);
	frame(3);
	frame(3);
	vi.advanceTimersByTime(PACKET_MS - 5);
	for (
		let elapsed = PACKET_MS;
		elapsed <= STALE_MS + 40;
		elapsed += PACKET_MS
	) {
		frame(1);
		vi.advanceTimersByTime(PACKET_MS);
	}

	// The continuing input's audio waited until both went stale, so it all goes
	// out together, as a backlog does.
	const afterQuiet = sentAt.filter((at) => at - stoppedAt > 3 * PACKET_MS);
	expect(new Set(afterQuiet.slice(0, 9)).size).toBe(1);
});
