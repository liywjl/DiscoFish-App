const TIMELINE_AUDIO_MAGIC = 0x3154504c; // "LPT1" little-endian
export const TIMELINE_AUDIO_VERSION = 1;
export const TIMELINE_AUDIO_VERSION_2 = 2;
// v1 fixed header: magic u32, version u16, headerLen u16, kind u8, channels u8,
// sampleRate u32, frameCount u32, firstFrameIndex f64, serverTimeMs f64,
// timelineIdLen u16 @34. Audio section is raw interleaved Float32 PCM.
const TIMELINE_AUDIO_V1_FIXED_HEADER_BYTES = 36;
// v2 fixed header: identical through serverTimeMs (bytes 0-33), then
// codec u8 @34 (0=pcm-f32, 1=opus), timelineIdLen u16 @35. For opus, the
// audio section is a sequence of length-prefixed opus frames (see
// opus-frames.ts); frameCount remains the number of decoded PCM frames the
// payload represents.
const TIMELINE_AUDIO_V2_FIXED_HEADER_BYTES = 37;

export const TIMELINE_AUDIO_CODEC_PCM_F32 = 0;
const TIMELINE_AUDIO_CODEC_OPUS = 1;

export type TimelineKind = "stream" | "channel";
export type TimelineAudioCodec = "pcm" | "opus";

export interface TimelineAudioMetadata {
	timelineId: string;
	timelineKind: TimelineKind;
	firstFrameIndex: number;
	frameCount: number;
	sampleRate: number;
	channels: number;
	serverTimeMs: number;
	/**
	 * Payload codec. Absent (or "pcm") means raw interleaved Float32 PCM —
	 * v1 packets never carry this field. "opus" means the audio section is a
	 * sequence of length-prefixed opus frames and is only emitted as v2.
	 */
	codec?: TimelineAudioCodec;
}

export interface TimelineAudioPacket {
	metadata: TimelineAudioMetadata;
	audioData: ArrayBuffer;
}

export type ClockSyncRequestMessage = {
	type: "clock_sync_request";
	clientTimeMs: number;
};

export type ClockSyncResponseMessage = {
	type: "clock_sync_response";
	clientTimeMs: number;
	serverTimeMs: number;
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const MAX_ENCODED_TIMELINE_IDS = 256;
const encodedTimelineIds = new Map<string, Uint8Array>();

function encodeTimelineId(timelineId: string): Uint8Array {
	const cached = encodedTimelineIds.get(timelineId);
	if (cached) return cached;
	if (encodedTimelineIds.size >= MAX_ENCODED_TIMELINE_IDS) {
		encodedTimelineIds.clear();
	}
	const encoded = textEncoder.encode(timelineId);
	encodedTimelineIds.set(timelineId, encoded);
	return encoded;
}

function toArrayBuffer(view: ArrayBufferView): ArrayBuffer {
	const out = new ArrayBuffer(view.byteLength);
	new Uint8Array(out).set(
		new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
	);
	return out;
}

function getTimelineKindByte(kind: TimelineKind): number {
	return kind === "channel" ? 2 : 1;
}

function getTimelineKind(byte: number): TimelineKind {
	return byte === 2 ? "channel" : "stream";
}

export function isTimelineAudioPacket(
	data: ArrayBuffer | ArrayBufferView,
): boolean {
	const view = ArrayBuffer.isView(data)
		? new DataView(data.buffer, data.byteOffset, data.byteLength)
		: new DataView(data);
	return (
		view.byteLength >= TIMELINE_AUDIO_V1_FIXED_HEADER_BYTES &&
		view.getUint32(0, true) === TIMELINE_AUDIO_MAGIC
	);
}

export function encodeTimelineAudioPacket(
	metadata: TimelineAudioMetadata,
	audio: ArrayBufferView,
): ArrayBuffer {
	const timelineIdBytes = encodeTimelineId(metadata.timelineId);
	if (timelineIdBytes.length > 65535) {
		throw new Error("Timeline id is too long");
	}

	// PCM packets stay on v1 so legacy clients keep decoding them unchanged;
	// opus requires the v2 layout with its codec byte.
	const isOpus = metadata.codec === "opus";
	const fixedHeaderBytes = isOpus
		? TIMELINE_AUDIO_V2_FIXED_HEADER_BYTES
		: TIMELINE_AUDIO_V1_FIXED_HEADER_BYTES;
	const headerBytes = fixedHeaderBytes + timelineIdBytes.length;
	const out = new ArrayBuffer(headerBytes + audio.byteLength);
	const view = new DataView(out);

	view.setUint32(0, TIMELINE_AUDIO_MAGIC, true);
	view.setUint16(
		4,
		isOpus ? TIMELINE_AUDIO_VERSION_2 : TIMELINE_AUDIO_VERSION,
		true,
	);
	view.setUint16(6, headerBytes, true);
	view.setUint8(8, getTimelineKindByte(metadata.timelineKind));
	view.setUint8(9, metadata.channels);
	view.setUint32(10, metadata.sampleRate, true);
	view.setUint32(14, metadata.frameCount, true);
	view.setFloat64(18, metadata.firstFrameIndex, true);
	view.setFloat64(26, metadata.serverTimeMs, true);
	if (isOpus) {
		view.setUint8(34, TIMELINE_AUDIO_CODEC_OPUS);
		view.setUint16(35, timelineIdBytes.length, true);
	} else {
		view.setUint16(34, timelineIdBytes.length, true);
	}

	new Uint8Array(out, fixedHeaderBytes, timelineIdBytes.length).set(
		timelineIdBytes,
	);
	new Uint8Array(out, headerBytes, audio.byteLength).set(
		new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength),
	);

	return out;
}

interface VersionedHeader {
	fixedHeaderBytes: number;
	timelineIdBytes: number;
	codec?: TimelineAudioCodec;
}

function decodeCodecByte(codecByte: number): TimelineAudioCodec {
	if (codecByte === TIMELINE_AUDIO_CODEC_PCM_F32) return "pcm";
	if (codecByte === TIMELINE_AUDIO_CODEC_OPUS) return "opus";
	throw new Error(`Unsupported timeline audio codec: ${codecByte}`);
}

function readVersionedHeader(view: DataView, version: number): VersionedHeader {
	if (version === TIMELINE_AUDIO_VERSION) {
		// v1 carries no codec byte and always means pcm.
		return {
			fixedHeaderBytes: TIMELINE_AUDIO_V1_FIXED_HEADER_BYTES,
			timelineIdBytes: view.getUint16(34, true),
		};
	}
	if (view.byteLength < TIMELINE_AUDIO_V2_FIXED_HEADER_BYTES) {
		throw new Error("Invalid timeline audio header");
	}
	return {
		fixedHeaderBytes: TIMELINE_AUDIO_V2_FIXED_HEADER_BYTES,
		timelineIdBytes: view.getUint16(35, true),
		codec: decodeCodecByte(view.getUint8(34)),
	};
}

export function decodeTimelineAudioPacket(
	data: ArrayBuffer | ArrayBufferView,
): TimelineAudioPacket | null {
	const buffer = ArrayBuffer.isView(data) ? toArrayBuffer(data) : data;
	const view = new DataView(buffer);

	if (!isTimelineAudioPacket(buffer)) return null;

	const version = view.getUint16(4, true);
	if (
		version !== TIMELINE_AUDIO_VERSION &&
		version !== TIMELINE_AUDIO_VERSION_2
	) {
		throw new Error(`Unsupported timeline audio version: ${version}`);
	}

	const { fixedHeaderBytes, timelineIdBytes, codec } = readVersionedHeader(
		view,
		version,
	);

	const headerBytes = view.getUint16(6, true);
	if (
		headerBytes < fixedHeaderBytes ||
		headerBytes > buffer.byteLength ||
		fixedHeaderBytes + timelineIdBytes > headerBytes
	) {
		throw new Error("Invalid timeline audio header");
	}

	const timelineId = textDecoder.decode(
		new Uint8Array(buffer, fixedHeaderBytes, timelineIdBytes),
	);
	const audioData = buffer.slice(headerBytes);

	return {
		metadata: {
			timelineId,
			timelineKind: getTimelineKind(view.getUint8(8)),
			channels: view.getUint8(9),
			sampleRate: view.getUint32(10, true),
			frameCount: view.getUint32(14, true),
			firstFrameIndex: view.getFloat64(18, true),
			serverTimeMs: view.getFloat64(26, true),
			...(codec !== undefined ? { codec } : {}),
		},
		audioData,
	};
}
