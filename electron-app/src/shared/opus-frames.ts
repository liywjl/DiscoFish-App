/**
 * Length-prefixed Opus frame packing.
 *
 * The audio section of an opus timeline packet (protocol v2) is a sequence
 * of independent Opus frames, each prefixed with its byte length as a
 * little-endian u16. A 100ms packet carries 5 x 20ms frames.
 *
 *   [u16 len][frame bytes][u16 len][frame bytes]...
 */

// Longer than the host's quietest steady flow: a recorder period of 8192 frames
// at 44.1kHz arrives as one burst about every 190ms.
export const OPUS_QUIET_SPELL_MS = 250;

const FRAME_LENGTH_PREFIX_BYTES = 2;
const MAX_OPUS_FRAME_BYTES = 65535;

export function packOpusFrames(frames: Uint8Array[]): Uint8Array {
	let totalBytes = 0;
	for (const frame of frames) {
		if (frame.byteLength > MAX_OPUS_FRAME_BYTES) {
			throw new Error(`Opus frame too large: ${frame.byteLength} bytes`);
		}
		totalBytes += FRAME_LENGTH_PREFIX_BYTES + frame.byteLength;
	}

	const out = new Uint8Array(totalBytes);
	const view = new DataView(out.buffer);
	let offset = 0;
	for (const frame of frames) {
		view.setUint16(offset, frame.byteLength, true);
		offset += FRAME_LENGTH_PREFIX_BYTES;
		out.set(frame, offset);
		offset += frame.byteLength;
	}
	return out;
}

export function unpackOpusFrames(
	data: ArrayBuffer | ArrayBufferView,
): Uint8Array[] {
	const bytes = ArrayBuffer.isView(data)
		? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
		: new Uint8Array(data);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

	const frames: Uint8Array[] = [];
	let offset = 0;
	while (offset < bytes.byteLength) {
		if (offset + FRAME_LENGTH_PREFIX_BYTES > bytes.byteLength) {
			throw new Error("Truncated opus frame length prefix");
		}
		const frameLength = view.getUint16(offset, true);
		offset += FRAME_LENGTH_PREFIX_BYTES;
		if (offset + frameLength > bytes.byteLength) {
			throw new Error("Truncated opus frame payload");
		}
		// slice() copies so each frame owns its bytes independent of the packet.
		frames.push(bytes.slice(offset, offset + frameLength));
		offset += frameLength;
	}
	return frames;
}
