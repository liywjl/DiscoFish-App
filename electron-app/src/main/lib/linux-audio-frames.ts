import { HelperFrameKind } from "@discofish/protocol";

export const SAMPLE_RATE = 48000;
export const CHANNELS = 2;
/** 20ms of stereo Float32 — matches the cadence the macOS helper sends. */
const FRAME_SAMPLES = 960;
export const FRAME_BYTES =
	FRAME_SAMPLES * CHANNELS * Float32Array.BYTES_PER_ELEMENT;
export const HEADER_BYTES = 8;
/**
 * Frame kind, per the server's routing: kind=0 → streamId `stream_<id>`,
 * kind=1 → `window_<id>`. The host UI drives everything through the window
 * list, so captures it starts are kind=1.
 */
const CAPTURE_FRAME_KIND = HelperFrameKind.window;

const SOUND_LEVEL = 0.0001;

/** Silent streams can carry -0.0, so this reads samples rather than bytes. */
export function frameHasSound(frame: Buffer): boolean {
	const bytesPerSample = Float32Array.BYTES_PER_ELEMENT;
	for (let at = HEADER_BYTES; at < frame.length; at += bytesPerSample) {
		if (Math.abs(frame.readFloatLE(at)) > SOUND_LEVEL) return true;
	}
	return false;
}

/**
 * pw-record's stdout chunks don't align to frame boundaries, so buffer and
 * emit fixed frames. The server rejects any payload that isn't a whole number
 * of interleaved stereo samples.
 */
export class AudioFrameAssembler {
	private readonly inputId: number;
	private readonly emit: (frame: Buffer) => void;
	private frame: Buffer;
	private filled = 0;

	constructor(inputId: number, emit: (frame: Buffer) => void) {
		this.inputId = inputId;
		this.emit = emit;
		this.frame = this.createFrame();
	}

	push(chunk: Buffer): void {
		let offset = 0;
		while (offset < chunk.length) {
			const copied = chunk.copy(this.frame, HEADER_BYTES + this.filled, offset);
			this.filled += copied;
			offset += copied;
			if (this.filled === FRAME_BYTES) this.flush();
		}
	}

	reset(): void {
		this.filled = 0;
	}

	private flush(): void {
		this.emit(this.frame);
		this.frame = this.createFrame();
		this.filled = 0;
	}

	private createFrame(): Buffer {
		const frame = Buffer.allocUnsafe(HEADER_BYTES + FRAME_BYTES);
		frame.writeUInt32LE(CAPTURE_FRAME_KIND, 0);
		frame.writeUInt32LE(this.inputId, 4);
		return frame;
	}
}
