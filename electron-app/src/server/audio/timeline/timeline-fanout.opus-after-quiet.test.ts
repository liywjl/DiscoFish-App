// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { OpusStreamDecoder } from "../../../renderer/guest/connection/opus-stream-decoder";
import { createWasmOpusDecoder } from "../../../renderer/guest/connection/wasm-opus-decoder";
import { decodeTimelineAudioPacket } from "../../../shared/timeline-protocol";
import { ListenerSessions } from "../../listeners/listener-sessions";
import { TimelineOpusEncoder } from "../opus-encoder";
import { TimelineEncoders } from "./timeline-encoders";
import { createTimelineFanout } from "./timeline-fanout";

const PACKET_FRAMES = 960;
const PACKET_MS = 20;

function fakeClient() {
	const sent: Buffer[] = [];
	return {
		readyState: WebSocket.OPEN,
		bufferedAmount: 0,
		send: (data: Buffer) => sent.push(data),
		sent,
	} as unknown as WebSocket & { sent: Buffer[] };
}

function tonePacket(amplitude: number, start: number, hz = 700) {
	const samples = new Float32Array(PACKET_FRAMES * 2);
	for (let i = 0; i < PACKET_FRAMES; i++) {
		const v = amplitude * Math.sin((2 * Math.PI * hz * (start + i)) / 48000);
		samples[i * 2] = v;
		samples[i * 2 + 1] = v;
	}
	return Buffer.from(samples.buffer);
}

function peak(samples: Float32Array) {
	let p = 0;
	for (const s of samples) p = Math.max(p, Math.abs(s));
	return p;
}

function amplitudeAt(samples: Float32Array, hz: number, frames: number) {
	const c = 2 * Math.cos((2 * Math.PI * hz) / 48000);
	let s1 = 0;
	let s2 = 0;
	for (let i = 0; i < frames; i++) {
		const s0 = samples[i * 2] + c * s1 - s2;
		s2 = s1;
		s1 = s0;
	}
	return (2 / frames) * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2));
}

function listenOnOpus() {
	const clients = new Set<WebSocket>();
	const channel = { id: "c2", clients };
	const sessions = new ListenerSessions(() => channel);
	const fanout = createTimelineFanout({
		encoders: new TimelineEncoders(() => new TimelineOpusEncoder()),
		sessions,
		metrics: { audio: { encodeTimes: [] }, recordSentAudio() {} } as never,
		diagnostics: { record() {} } as never,
	});
	const join = () => {
		const client = fakeClient();
		sessions.open(client, undefined);
		sessions.attach(client, channel, "opus");
		return client;
	};
	const listener = join();
	let frame = 0;
	return {
		listener,
		join,
		send(amplitude: number, hz?: number) {
			fanout.send("channel", "c2", tonePacket(amplitude, frame, hz), clients);
			frame += PACKET_FRAMES;
			vi.advanceTimersByTime(PACKET_MS);
		},
	};
}

// The listener keeps one decoder for the whole subscription.
async function decodeAll(packets: Buffer[]) {
	const decoded: Float32Array[] = [];
	const decoder = new OpusStreamDecoder({
		createDecoder: createWasmOpusDecoder,
		onDecoded: (pcm) => decoded.push(pcm),
		onError: (error) => {
			throw error;
		},
	});
	await vi.waitFor(() => expect(decoder.isReady).toBe(true));
	for (const packet of packets) {
		const { audioData, metadata } = decodeTimelineAudioPacket(
			packet.buffer.slice(
				packet.byteOffset,
				packet.byteOffset + packet.byteLength,
			) as ArrayBuffer,
		) as NonNullable<ReturnType<typeof decodeTimelineAudioPacket>>;
		decoder.push(audioData, metadata);
	}
	// After a quiet spell the decoder starts afresh, which takes a moment.
	await vi.waitFor(() =>
		expect(decoder.isReady && decoder.queuedPacketCount === 0).toBe(true),
	);
	decoder.destroy();
	return decoded;
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["performance"] });
});

afterEach(() => {
	vi.useRealTimers();
});

it("an Opus listener hears silence, not the paused music, when a channel's audio comes back as silence", async () => {
	const { listener, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.25);
	// The player pauses and its capture stops; half a minute later the app's
	// other stream, which only carries silence, is captured instead.
	vi.advanceTimersByTime(30_000);
	const sentBeforeResume = listener.sent.length;
	for (let p = 0; p < 10; p++) send(0);

	const decoded = await decodeAll(listener.sent);
	const afterResume = decoded.slice(sentBeforeResume);
	expect(peak(decoded[sentBeforeResume - 1])).toBeGreaterThan(0.2);
	expect(afterResume).toHaveLength(10);
	expect(Math.max(...afterResume.map(peak))).toBeLessThan(0.01);
});

it("an Opus listener hears the next track start without the end of the last one", async () => {
	const { listener, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.25, 900);
	// A player that closes its stream between tracks.
	vi.advanceTimersByTime(400);
	const firstOfNextTrack = listener.sent.length;
	for (let p = 0; p < 10; p++) send(0.25, 1100);

	const decoded = await decodeAll(listener.sent);
	const start = decoded[firstOfNextTrack];
	expect(amplitudeAt(start, 900, 288)).toBeLessThan(0.01);
	expect(amplitudeAt(decoded[firstOfNextTrack + 1], 1100, 288)).toBeGreaterThan(
		0.2,
	);
});

it("keeps every frame of music that a short host stall delivers late", async () => {
	const { listener, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.25);
	vi.advanceTimersByTime(100);
	const firstAfterStall = listener.sent.length;
	for (let p = 0; p < 10; p++) send(0.25);

	const decoded = await decodeAll(listener.sent);
	const start = decoded[firstAfterStall];
	expect(amplitudeAt(start, 700, 288)).toBeGreaterThan(0.2);
});

it("an Opus listener who joins while a channel is quiet hears silence, not the paused music, when its audio comes back as silence", async () => {
	const { join, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.25);
	vi.advanceTimersByTime(10_000);
	const lateListener = join();
	vi.advanceTimersByTime(20_000);
	for (let p = 0; p < 10; p++) send(0);

	const decoded = await decodeAll(lateListener.sent);
	expect(decoded).toHaveLength(10);
	expect(Math.max(...decoded.map(peak))).toBeLessThan(0.01);
});

it("an Opus listener who joins while a channel is quiet hears the next track start without the end of the last one", async () => {
	const { join, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.5, 900);
	vi.advanceTimersByTime(10_000);
	const lateListener = join();
	vi.advanceTimersByTime(10_000);
	for (let p = 0; p < 10; p++) send(0.25, 1100);

	const decoded = await decodeAll(lateListener.sent);
	const [first] = decoded;
	expect(peak(first.subarray(0, 312 * 2))).toBeLessThan(0.01);
	expect(peak(first)).toBeLessThanOrEqual(0.27);
	expect(amplitudeAt(decoded[1], 1100, 288)).toBeGreaterThan(0.2);
});

it("an Opus listener who joins while a channel plays hears it from the first packet", async () => {
	const { join, send } = listenOnOpus();
	for (let p = 0; p < 50; p++) send(0.25);
	const lateListener = join();
	for (let p = 0; p < 10; p++) send(0.25);

	const decoded = await decodeAll(lateListener.sent);
	expect(peak(decoded[0])).toBeGreaterThan(0.05);
});
