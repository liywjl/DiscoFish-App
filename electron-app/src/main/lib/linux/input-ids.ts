/**
 * Every input is identified by one u32, since that is all the frame header
 * carries. Three kinds share that space, so they are namespaced:
 *
 *   0xFFFFFFFF            system audio
 *   high bit set          one PipeWire stream (serial in the low 31 bits)
 *   otherwise             a whole app (its pid; Linux pids stay under 2^22)
 *
 * Pids and serials are both small integers and would otherwise collide.
 */
export const SYSTEM_AUDIO_ID = 0xffffffff;
const STREAM_ID_FLAG = 0x80000000;
/** Leaves 0x7FFFFFFF unusable, so a serial can never encode to SYSTEM_AUDIO_ID. */
export const MAX_STREAM_SERIAL = 0x7ffffffe;

export function encodeStreamId(serial: number): number {
	// >>> 0 keeps the result an unsigned u32; bitwise ops in JS are signed.
	return (STREAM_ID_FLAG | serial) >>> 0;
}

export function decodeInput(
	id: number,
):
	| { kind: "system" }
	| { kind: "stream"; serial: number }
	| { kind: "app"; pid: number } {
	if (id === SYSTEM_AUDIO_ID) return { kind: "system" };
	if ((id & STREAM_ID_FLAG) !== 0) {
		return { kind: "stream", serial: (id & ~STREAM_ID_FLAG) >>> 0 };
	}
	return { kind: "app", pid: id };
}
