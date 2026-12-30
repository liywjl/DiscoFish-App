// @vitest-environment node
import { OpusDecoder } from "opus-decoder";
import { expect, it } from "vitest";
import WebSocket from "ws";
import { unpackOpusFrames } from "../../../shared/opus-frames";
import { decodeTimelineAudioPacket } from "../../../shared/timeline-protocol";
import { ListenerSessions } from "./listener-sessions";
import { TimelineOpusEncoder } from "./opus-encoder";
import { TimelineEncoders } from "./timeline-encoders";
import { createTimelineFanout } from "./timeline-fanout";

function fakeClient() {
	const sent: Buffer[] = [];
	return {
		readyState: WebSocket.OPEN,
		bufferedAmount: 0,
		send: (data: Buffer) => sent.push(data),
		sent,
	} as unknown as WebSocket & { sent: Buffer[] };
}

function tonePacket(amplitude: number, start: number) {
	const samples = new Float32Array(1920);
	for (let i = 0; i < 960; i++) {
		const v = amplitude * Math.sin((2 * Math.PI * 1000 * (start + i)) / 48000);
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

it("a returning Opus listener hears only what's playing now, not what the encoder held since the last one left", async () => {
	const clients = new Set<WebSocket>();
	const encoders = new TimelineEncoders(() => new TimelineOpusEncoder());
	const sessions = new ListenerSessions(
		() => clients,
		(timelineKey) => encoders.release(timelineKey),
	);
	const fanout = createTimelineFanout({
		frameCounters: new Map(),
		encoders,
		sessions,
		metrics: { audio: { encodeTimes: [] }, recordSentAudio() {} } as never,
		diagnostics: { record() {} } as never,
	});
	const audience = { kind: "channel" as const, id: "c1", clients };
	const pcmSibling = fakeClient();
	const opusListener = fakeClient();
	sessions.open(pcmSibling, undefined);
	sessions.open(opusListener, undefined);
	sessions.attach(pcmSibling, audience, "pcm");
	sessions.attach(opusListener, audience, "opus");

	let frame = 0;
	for (let p = 0; p < 50; p++) {
		fanout.send("channel", "c1", tonePacket(0.25, frame), clients);
		frame += 960;
	}
	sessions.detach(opusListener);
	// The source falls silent while only the PCM listener remains.
	for (let p = 0; p < 50; p++) {
		fanout.send("channel", "c1", tonePacket(0, frame), clients);
		frame += 960;
	}
	opusListener.sent.length = 0;
	sessions.attach(opusListener, audience, "opus");
	fanout.send("channel", "c1", tonePacket(0, frame), clients);

	const packet = opusListener.sent[0];
	const decoded = decodeTimelineAudioPacket(
		packet.buffer.slice(
			packet.byteOffset,
			packet.byteOffset + packet.byteLength,
		) as ArrayBuffer,
	);
	const decoder = new OpusDecoder();
	await decoder.ready;
	const { channelData } = decoder.decodeFrames(
		unpackOpusFrames(decoded?.audioData as ArrayBuffer),
	);
	decoder.free();
	expect(peak(channelData[0])).toBeLessThan(0.01);
});

it("forgets what the encoder held once its only listener leaves", async () => {
	const clients = new Set<WebSocket>();
	const encoders = new TimelineEncoders(() => new TimelineOpusEncoder());
	const sessions = new ListenerSessions(
		() => clients,
		(timelineKey) => encoders.release(timelineKey),
	);
	const fanout = createTimelineFanout({
		frameCounters: new Map(),
		encoders,
		sessions,
		metrics: { audio: { encodeTimes: [] }, recordSentAudio() {} } as never,
		diagnostics: { record() {} } as never,
	});
	const audience = { kind: "channel" as const, id: "c1", clients };
	const listener = fakeClient();
	sessions.open(listener, undefined);
	sessions.attach(listener, audience, "opus");
	let frame = 0;
	for (let p = 0; p < 50; p++) {
		fanout.send("channel", "c1", tonePacket(0.25, frame), clients);
		frame += 960;
	}

	sessions.detach(listener);
	listener.sent.length = 0;
	sessions.attach(listener, audience, "opus");
	fanout.send("channel", "c1", tonePacket(0, frame), clients);

	const packet = listener.sent[0];
	const decoded = decodeTimelineAudioPacket(
		packet.buffer.slice(
			packet.byteOffset,
			packet.byteOffset + packet.byteLength,
		) as ArrayBuffer,
	);
	const decoder = new OpusDecoder();
	await decoder.ready;
	const { channelData } = decoder.decodeFrames(
		unpackOpusFrames(decoded?.audioData as ArrayBuffer),
	);
	decoder.free();
	expect(peak(channelData[0])).toBeLessThan(0.01);
});
