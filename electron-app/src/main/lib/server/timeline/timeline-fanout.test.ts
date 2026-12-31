import { createDiagnostics } from "@discofish/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { calculateChunkServerTimeMs } from "../../../../shared/timeline-clock";
import {
	decodeTimelineAudioPacket,
	type TimelineAudioMetadata,
} from "../../../../shared/timeline-protocol";
import { SAMPLE_RATE } from "../audio-config";
import { createTimelineFanout } from "./timeline-fanout";

const FRAMES_PER_PACKET = 960;
const PACKET_MS = (FRAMES_PER_PACKET / SAMPLE_RATE) * 1000;

function createHarness() {
	let nowMs = 5000;
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	vi.spyOn(performance, "now").mockImplementation(() => nowMs);
	function advance(ms: number) {
		nowMs += ms;
		vi.advanceTimersByTime(ms);
	}
	const fanout = createTimelineFanout({
		encoders: { encoderFor: vi.fn(), release: vi.fn() },
		sessions: {
			receivesOpus: () => false,
			hasOpusSubscribers: () => false,
		},
		metrics: {
			audio: {
				framesDropped: 0,
				softBackpressureDrops: 0,
				hardBackpressureDisconnects: 0,
				framesEncoded: 0,
				encodeTimes: { push: vi.fn() },
			},
			recordSentAudio: vi.fn(),
		},
		diagnostics: createDiagnostics(),
	} as unknown as Parameters<typeof createTimelineFanout>[0]);
	const packets: TimelineAudioMetadata[] = [];
	const client = {
		readyState: WebSocket.OPEN,
		bufferedAmount: 0,
		send(packet: Buffer) {
			const decoded = decodeTimelineAudioPacket(packet);
			if (decoded) packets.push(decoded.metadata);
		},
	} as unknown as WebSocket;
	const payload = Buffer.alloc(FRAMES_PER_PACKET * 2 * 4);
	let carriedFrames = 0;

	return {
		packets,
		retire: () => fanout.retire("channel", "red"),
		send: (channelId = "red") =>
			fanout.send("channel", channelId, payload, [client]),
		sendPackets(count: number) {
			for (let packet = 0; packet < count; packet++) {
				fanout.send("channel", "red", payload, [client]);
				advance(PACKET_MS);
			}
		},
		// A recorder period of this many frames, cut into packets that arrive
		// together, the remainder carried into the next period.
		sendRecorderPeriods(count: number, periodFrames: number) {
			for (let period = 0; period < count; period++) {
				carriedFrames += periodFrames;
				for (
					;
					carriedFrames >= FRAMES_PER_PACKET;
					carriedFrames -= FRAMES_PER_PACKET
				)
					fanout.send("channel", "red", payload, [client]);
				advance((periodFrames / SAMPLE_RATE) * 1000);
			}
		},
		advance,
		now: () => nowMs,
	};
}

function anchorOf(metadata: TimelineAudioMetadata) {
	return {
		firstFrameIndex: metadata.firstFrameIndex,
		serverTimeMs: metadata.serverTimeMs,
		sampleRate: metadata.sampleRate,
	};
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("createTimelineFanout timeline", () => {
	it("gives listeners joining either side of a capture gap the same timeline", () => {
		const { packets, sendPackets, advance } = createHarness();
		sendPackets(50);
		const beforeGap = anchorOf(packets[0]);

		advance(800);
		sendPackets(50);
		const afterGap = anchorOf(packets[packets.length - 25]);
		const frame = packets[packets.length - 1].firstFrameIndex;

		expect(calculateChunkServerTimeMs(frame, beforeGap)).toBeCloseTo(
			calculateChunkServerTimeMs(frame, afterGap),
			3,
		);
	});

	it("keeps frames on the wall clock after a capture gap", () => {
		const { packets, sendPackets, advance, now } = createHarness();
		sendPackets(50);
		advance(3000);
		sendPackets(50);

		const last = packets[packets.length - 1];
		const lastSentAtMs = now() - PACKET_MS;
		const expectedMs = calculateChunkServerTimeMs(
			last.firstFrameIndex,
			anchorOf(packets[0]),
		);

		expect(Math.abs(expectedMs - lastSentAtMs)).toBeLessThan(100);
	});

	it("places audio on the wall clock from the first packet after a pause", () => {
		const { packets, sendPackets, advance, now } = createHarness();
		sendPackets(10);
		advance(1200);
		const resumedAtMs = now();
		sendPackets(5);

		expect(packets[10].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
		expect(packets[11].serverTimeMs).toBeCloseTo(resumedAtMs + PACKET_MS, 0);
	});

	it("places the first packet after a short pause on the wall clock", () => {
		const { packets, sendPackets, advance, now } = createHarness();
		sendPackets(10);
		advance(450);
		const resumedAtMs = now();
		sendPackets(5);

		const firstAfterPause = packets[10];
		expect(firstAfterPause.serverTimeMs).toBeGreaterThan(resumedAtMs - 100);
	});

	it("sends a lone packet after a pause within one packet period, on the wall clock", () => {
		const { packets, send, sendPackets, advance, now } = createHarness();
		sendPackets(10);
		advance(450);
		const resumedAtMs = now();
		send();
		expect(packets).toHaveLength(10);

		advance(PACKET_MS);
		expect(packets).toHaveLength(11);
		expect(packets[10].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
	});

	it("places a pause's first recorder period on the wall clock when it fills two packets", () => {
		const { packets, send, sendPackets, advance, now } = createHarness();
		const recorderPeriodMs = (1024 / SAMPLE_RATE) * 1000;
		sendPackets(10);
		advance(450);
		const resumedAtMs = now();
		send();
		send();
		for (let period = 0; period < 5; period++) {
			advance(recorderPeriodMs);
			send();
		}

		expect(packets[10].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
		expect(packets[11].serverTimeMs).toBeCloseTo(resumedAtMs + PACKET_MS, 0);
	});

	it("places a pause's first recorder period on the wall clock when it fills three packets", () => {
		const { packets, send, sendPackets, advance, now } = createHarness();
		// A 2048-frame quantum, PipeWire's default largest, is cut into two or
		// three packets per period.
		const recorderPeriodMs = (2048 / SAMPLE_RATE) * 1000;
		sendPackets(10);
		advance(450);
		const resumedAtMs = now();
		send();
		send();
		send();
		for (let period = 0; period < 5; period++) {
			advance(recorderPeriodMs);
			send();
			send();
		}

		expect(packets[10].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
		expect(packets[12].serverTimeMs).toBeCloseTo(
			resumedAtMs + 2 * PACKET_MS,
			0,
		);
	});

	it.each([
		4096, 8192,
	])("places a pause's first recorder period on the wall clock with a %i-frame quantum", (quantum) => {
		const { packets, sendRecorderPeriods, advance, now } = createHarness();
		sendRecorderPeriods(20, quantum);
		const beforePause = packets.length;
		advance(700);
		const resumedAtMs = now();
		sendRecorderPeriods(4, quantum);

		expect(packets[beforePause].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
	});

	it.each([
		[4096, 120],
		[8192, 200],
	])("keeps a stall's backlog contiguous with a %i-frame quantum", (quantum, stallMs) => {
		const { packets, sendRecorderPeriods, advance } = createHarness();
		sendRecorderPeriods(20, quantum);
		const beforeStall = packets.length;
		// Two periods wait in the recorder's pipe while the host is stalled.
		advance(stallMs);
		sendRecorderPeriods(1, 2 * quantum);
		sendRecorderPeriods(4, quantum);

		expect(packets[beforeStall].firstFrameIndex).toBe(
			beforeStall * FRAMES_PER_PACKET,
		);
	});

	it("places a pause's first recorder period on the wall clock when the next period comes a little early", () => {
		const { packets, send, sendPackets, advance, now } = createHarness();
		sendPackets(10);
		advance(450);
		const resumedAtMs = now();
		send();
		send();
		advance(19);
		send();
		advance(PACKET_MS);

		expect(packets[10].serverTimeMs).toBeCloseTo(resumedAtMs, 0);
	});

	it("keeps a short stall's backlog contiguous", () => {
		const { packets, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		advance(120);
		for (let packet = 0; packet < 6; packet++) send();

		advance(PACKET_MS);
		expect(packets).toHaveLength(16);
		expect(packets[15].firstFrameIndex).toBe(15 * FRAMES_PER_PACKET);
	});

	it("keeps the smallest stall's backlog that leaves a gap contiguous", () => {
		const { packets, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		advance(101);
		for (let packet = 0; packet < 4; packet++) send();

		advance(PACKET_MS);
		expect(packets).toHaveLength(14);
		expect(packets[13].firstFrameIndex).toBe(13 * FRAMES_PER_PACKET);
	});

	it("keeps a stall's backlog contiguous when its first packet arrives on its own", () => {
		const { packets, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		// The capture helper sent one packet just before the host stalled for 300ms,
		// so it arrives first, and the audio that waited follows a moment later.
		advance(300);
		send();
		advance(12);
		for (let packet = 0; packet < 15; packet++) send();
		advance(PACKET_MS);
		sendPackets(10);

		const lastPacket = packets[packets.length - 1];
		expect(lastPacket.firstFrameIndex).toBe(35 * FRAMES_PER_PACKET);
	});

	it("drops a packet held after a pause when its timeline is retired", () => {
		const { packets, retire, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		advance(450);
		send();
		retire();

		advance(PACKET_MS);
		expect(packets).toHaveLength(10);
	});

	it("starts a retired channel's timeline again from the beginning", () => {
		const { packets, retire, send, sendPackets } = createHarness();
		sendPackets(10);
		retire();
		send();

		expect(packets[10].firstFrameIndex).toBe(0);
	});

	it("keeps each channel on its own timeline", () => {
		const { packets, send, sendPackets } = createHarness();
		sendPackets(10);
		send("blue");
		send();

		expect(packets[10].firstFrameIndex).toBe(0);
		expect(packets[11].firstFrameIndex).toBe(10 * FRAMES_PER_PACKET);
	});

	it("moves on in steps too small to hear for a slow sample clock", () => {
		const { packets, sendPackets, advance } = createHarness();
		for (let packet = 0; packet < 1000; packet++) {
			sendPackets(1);
			advance(PACKET_MS * 0.01);
		}

		const biggestSkipFrames = Math.max(
			...packets
				.slice(1)
				.map(
					(packet, index) =>
						packet.firstFrameIndex -
						packets[index].firstFrameIndex -
						FRAMES_PER_PACKET,
				),
		);
		const fifteenMsOfFrames = (15 / 1000) * SAMPLE_RATE;
		expect(biggestSkipFrames).toBeGreaterThan(0);
		expect(biggestSkipFrames).toBeLessThan(fifteenMsOfFrames);
	});

	it("does not let a jittery packet move the timeline", () => {
		const { packets, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		advance(15);
		send();

		const jittered = packets[packets.length - 1];
		expect(jittered.serverTimeMs).toBeCloseTo(
			calculateChunkServerTimeMs(
				jittered.firstFrameIndex,
				anchorOf(packets[0]),
			),
			3,
		);
	});

	it("keeps a stall's delivered backlog contiguous", () => {
		const { packets, send, sendPackets, advance } = createHarness();
		sendPackets(10);
		advance(500);
		for (let packet = 0; packet < 25; packet++) send();
		sendPackets(10);

		const lastPacket = packets[packets.length - 1];
		expect(lastPacket.firstFrameIndex).toBe(44 * FRAMES_PER_PACKET);
	});

	it("follows a sample clock that runs slower than the wall clock", () => {
		const { packets, sendPackets, advance, now } = createHarness();
		for (let packet = 0; packet < 1000; packet++) {
			sendPackets(1);
			advance(PACKET_MS * 0.01);
		}

		const last = packets[packets.length - 1];
		const lastSentAtMs = now() - PACKET_MS * 1.01;
		const expectedMs = calculateChunkServerTimeMs(
			last.firstFrameIndex,
			anchorOf(packets[0]),
		);

		expect(Math.abs(expectedMs - lastSentAtMs)).toBeLessThan(150);
	});
});
