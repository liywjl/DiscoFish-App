const MAGIC = 0x3154504c; // "LPT1" little-endian
const VERSION = 2;
// Fixed header: magic u32, version u16, headerLen u16, kind u8, channels u8,
// sampleRate u32, frameCount u32, firstFrameIndex f64, serverTimeMs f64,
// codec u8, timelineIdLen u16. The timeline id follows, then the audio.
const FIXED_HEADER_BYTES = 37;
const TIMELINE_KINDS = ["tone", "channel"] as const;
const CODECS = ["pcm", "opus"] as const;

export type TimelineKind = (typeof TIMELINE_KINDS)[number];
export type TimelineAudioCodec = (typeof CODECS)[number];

export interface TimelineAudioMetadata {
	timelineId: string;
	timelineKind: TimelineKind;
	firstFrameIndex: number;
	frameCount: number;
	sampleRate: number;
	channels: number;
	serverTimeMs: number;
	/** pcm is interleaved Float32 samples; opus is packed by opus-frames.ts. */
	codec: TimelineAudioCodec;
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

function isTimelineAudioPacket(data: ArrayBuffer): boolean {
	return (
		data.byteLength >= FIXED_HEADER_BYTES &&
		new DataView(data).getUint32(0, true) === MAGIC
	);
}

export function encodeTimelineAudioPacket(
	metadata: TimelineAudioMetadata,
	audio: ArrayBufferView,
): ArrayBuffer {
	const timelineId = encodeTimelineId(metadata.timelineId);
	const headerBytes = FIXED_HEADER_BYTES + timelineId.length;
	if (headerBytes > 0xffff) throw new Error("Timeline id is too long");

	const packet = new ArrayBuffer(headerBytes + audio.byteLength);
	const view = new DataView(packet);
	view.setUint32(0, MAGIC, true);
	view.setUint16(4, VERSION, true);
	view.setUint16(6, headerBytes, true);
	view.setUint8(8, TIMELINE_KINDS.indexOf(metadata.timelineKind));
	view.setUint8(9, metadata.channels);
	view.setUint32(10, metadata.sampleRate, true);
	view.setUint32(14, metadata.frameCount, true);
	view.setFloat64(18, metadata.firstFrameIndex, true);
	view.setFloat64(26, metadata.serverTimeMs, true);
	view.setUint8(34, CODECS.indexOf(metadata.codec));
	view.setUint16(35, timelineId.length, true);

	const bytes = new Uint8Array(packet);
	bytes.set(timelineId, FIXED_HEADER_BYTES);
	bytes.set(
		new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength),
		headerBytes,
	);
	return packet;
}

function readNamedByte<Name>(
	view: DataView,
	offset: number,
	names: readonly Name[],
	label: string,
): Name {
	const value = view.getUint8(offset);
	const name = names[value];
	if (name === undefined)
		throw new Error(`Unsupported timeline audio ${label}: ${value}`);
	return name;
}

export function decodeTimelineAudioPacket(
	data: ArrayBuffer | Uint8Array,
): TimelineAudioPacket | null {
	const packet =
		data instanceof ArrayBuffer ? data : Uint8Array.from(data).buffer;
	if (!isTimelineAudioPacket(packet)) return null;

	const view = new DataView(packet);
	const version = view.getUint16(4, true);
	if (version !== VERSION)
		throw new Error(`Unsupported timeline audio version: ${version}`);

	const headerBytes = view.getUint16(6, true);
	const timelineIdBytes = view.getUint16(35, true);
	if (
		headerBytes > packet.byteLength ||
		headerBytes < FIXED_HEADER_BYTES + timelineIdBytes
	)
		throw new Error("Invalid timeline audio header");

	return {
		metadata: {
			timelineId: textDecoder.decode(
				new Uint8Array(packet, FIXED_HEADER_BYTES, timelineIdBytes),
			),
			timelineKind: readNamedByte(view, 8, TIMELINE_KINDS, "kind"),
			channels: view.getUint8(9),
			sampleRate: view.getUint32(10, true),
			frameCount: view.getUint32(14, true),
			firstFrameIndex: view.getFloat64(18, true),
			serverTimeMs: view.getFloat64(26, true),
			codec: readNamedByte(view, 34, CODECS, "codec"),
		},
		audioData: packet.slice(headerBytes),
	};
}
