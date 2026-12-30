import { assert, describe, expect, it } from "vitest";
import { packOpusFrames, unpackOpusFrames } from "./opus-frames";
import {
	decodeTimelineAudioPacket,
	encodeTimelineAudioPacket,
	isTimelineAudioPacket,
	TIMELINE_AUDIO_CODEC_PCM_F32,
	TIMELINE_AUDIO_VERSION,
	TIMELINE_AUDIO_VERSION_2,
	type TimelineAudioMetadata,
} from "./timeline-protocol";

describe("timeline audio protocol", () => {
	const metadata: TimelineAudioMetadata = {
		timelineId: "channel:main",
		timelineKind: "channel",
		firstFrameIndex: 960,
		frameCount: 480,
		sampleRate: 48000,
		channels: 2,
		serverTimeMs: 123456.5,
	};

	it("encodes and decodes framed audio packets", () => {
		const audio = new Float32Array([0.1, -0.1, 0.2, -0.2]);
		const encoded = encodeTimelineAudioPacket(metadata, audio);
		const decoded = decodeTimelineAudioPacket(encoded);
		assert(decoded, "Expected a timeline audio packet");

		expect(decoded.metadata).toEqual(metadata);
		expect(Array.from(new Float32Array(decoded.audioData))).toEqual(
			Array.from(audio),
		);
	});

	it("detects legacy raw Float32 packets", () => {
		const legacy = new Float32Array([0.1, 0.2, 0.3, 0.4]);

		expect(isTimelineAudioPacket(legacy.buffer)).toBe(false);
		expect(decodeTimelineAudioPacket(legacy.buffer)).toBe(null);
	});

	it("rejects unsupported versions", () => {
		const audio = new Float32Array([0, 0]);
		const encoded = encodeTimelineAudioPacket(metadata, audio);
		const view = new DataView(encoded);
		view.setUint16(4, TIMELINE_AUDIO_VERSION_2 + 1, true);

		expect(() => decodeTimelineAudioPacket(encoded)).toThrow(
			"Unsupported timeline audio version",
		);
	});

	it("preserves a payload whose sample count matches frame count and channels", () => {
		const audio = new Float32Array(metadata.frameCount * metadata.channels);
		for (let i = 0; i < audio.length; i++) {
			audio[i] = Math.sin(i / 10) * 0.1;
		}

		const decoded = decodeTimelineAudioPacket(
			encodeTimelineAudioPacket(metadata, audio),
		);
		assert(decoded, "Expected a timeline audio packet");
		const decodedSamples = new Float32Array(decoded.audioData);

		expect(decoded.metadata.frameCount).toBe(metadata.frameCount);
		expect(decoded.metadata.channels).toBe(metadata.channels);
		expect(decodedSamples.length).toBe(
			decoded.metadata.frameCount * decoded.metadata.channels,
		);
		expect(decodedSamples[123]).toBeCloseTo(audio[123]);
	});

	it("emits version 1 for pcm metadata so legacy clients stay compatible", () => {
		const audio = new Float32Array([0.1, -0.1]);
		const implicitPcm = encodeTimelineAudioPacket(metadata, audio);
		const explicitPcm = encodeTimelineAudioPacket(
			{ ...metadata, codec: "pcm" },
			audio,
		);

		expect(new DataView(implicitPcm).getUint16(4, true)).toBe(
			TIMELINE_AUDIO_VERSION,
		);
		expect(new DataView(explicitPcm).getUint16(4, true)).toBe(
			TIMELINE_AUDIO_VERSION,
		);
		// v1 packets never carry a codec field on decode.
		expect(decodeTimelineAudioPacket(explicitPcm)?.metadata.codec).toBe(
			undefined,
		);
	});

	it("emits version 2 for opus metadata and round-trips frame sequences", () => {
		const opusAudio = packOpusFrames([
			new Uint8Array([1, 2, 3]),
			new Uint8Array([4, 5]),
			new Uint8Array([]),
			new Uint8Array([6]),
			new Uint8Array([7, 8, 9, 10]),
		]);
		const encoded = encodeTimelineAudioPacket(
			{ ...metadata, codec: "opus" },
			opusAudio,
		);

		expect(new DataView(encoded).getUint16(4, true)).toBe(
			TIMELINE_AUDIO_VERSION_2,
		);

		const decoded = decodeTimelineAudioPacket(encoded);
		assert(decoded, "Expected a timeline audio packet");
		expect(decoded.metadata).toEqual({ ...metadata, codec: "opus" });
		expect(decoded.metadata.frameCount).toBe(metadata.frameCount);

		const frames = unpackOpusFrames(decoded.audioData);
		expect(frames.map((f) => Array.from(f))).toEqual([
			[1, 2, 3],
			[4, 5],
			[],
			[6],
			[7, 8, 9, 10],
		]);
	});

	it("decodes v2 packets with an explicit pcm codec byte", () => {
		const encoded = encodeTimelineAudioPacket(
			{ ...metadata, codec: "opus" },
			new Float32Array([0.5, -0.5]),
		);
		new DataView(encoded).setUint8(34, TIMELINE_AUDIO_CODEC_PCM_F32);

		const decoded = decodeTimelineAudioPacket(encoded);
		assert(decoded, "Expected a timeline audio packet");
		expect(decoded.metadata.codec).toBe("pcm");
		expect(Array.from(new Float32Array(decoded.audioData))).toEqual([
			0.5, -0.5,
		]);
	});

	it("rejects unknown codec bytes in v2 packets", () => {
		const encoded = encodeTimelineAudioPacket(
			{ ...metadata, codec: "opus" },
			new Uint8Array([0, 0]),
		);
		new DataView(encoded).setUint8(34, 7);

		expect(() => decodeTimelineAudioPacket(encoded)).toThrow(
			"Unsupported timeline audio codec: 7",
		);
	});

	it("keeps independent stream identity in the packet header", () => {
		const encodedA = encodeTimelineAudioPacket(
			{ ...metadata, timelineKind: "stream", timelineId: "debug_tone_440hz" },
			new Float32Array([0, 0]),
		);
		const encodedB = encodeTimelineAudioPacket(
			{ ...metadata, timelineKind: "channel", timelineId: "channel_1" },
			new Float32Array([0, 0]),
		);

		expect(decodeTimelineAudioPacket(encodedA)?.metadata).toMatchObject({
			timelineKind: "stream",
			timelineId: "debug_tone_440hz",
		});
		expect(decodeTimelineAudioPacket(encodedB)?.metadata).toMatchObject({
			timelineKind: "channel",
			timelineId: "channel_1",
		});
	});
});
