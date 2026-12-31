/**
 * Streaming micro-resampler for gradual drift correction.
 *
 * Why this exists: correcting drift by setting `playbackRate` on each
 * AudioBufferSourceNode resamples every 100ms chunk independently. A chunk
 * played at rate r consumes a non-integer number of output samples, so each
 * chunk boundary lands sub-sample off — a phase discontinuity every 100ms,
 * audible as a faint crackle/tick train on tonal material.
 *
 * Instead, we time-stretch the samples ourselves before scheduling, with two
 * pieces of state carried across packets so the waveform stays continuous at
 * every boundary:
 *   - `phase`: the fractional read position left over from the previous packet
 *   - `tail`: the previous packet's final frames, so interpolation can bridge
 *     the boundary between packets
 * Output is always a whole number of frames, scheduled at playbackRate 1, so
 * Web Audio scheduling stays sample-exact.
 *
 * Interpolation is cubic because linear visibly dulls treble as the read position
 * moves between samples: at +0.5% it made a 15kHz tone wobble by 3.9 dB at 240Hz.
 * Any interpolation loses some, so `finishResampling` hands back untouched audio
 * as soon as correction ends rather than staying part way between samples.
 */

// Interpolating needs one frame before the read position and two after it.
const TAIL_FRAMES = 3;
const FRAMES_AFTER_READ = 2;

export interface MicroResamplerState {
	/** Fractional read offset into the virtual input, in [0, ratio). */
	phase: number;
	/** Final interleaved frames of the previous packet. */
	tail: Float32Array | null;
	/** Whether correction is under way, and audio must pass through here. */
	engaged: boolean;
}

export function createMicroResamplerState(): MicroResamplerState {
	return { phase: 0, tail: null, engaged: false };
}

/**
 * Resample one interleaved packet by `ratio` (output duration = input
 * duration / ratio; ratio > 1 plays faster). Mutates `state` to carry
 * continuity into the next packet. Returns a new interleaved Float32Array
 * with a whole number of frames (possibly 0 for degenerate inputs).
 */
export function resampleInterleaved(
	state: MicroResamplerState,
	input: Float32Array,
	channels: number,
	ratio: number,
): Float32Array {
	if (
		channels <= 0 ||
		!Number.isFinite(ratio) ||
		ratio <= 0 ||
		input.length === 0 ||
		input.length % channels !== 0
	) {
		return input;
	}

	const source = createVirtualInput(state, input, channels);
	const start = source.tailFrames > 0 ? 1 + state.phase : state.phase;
	// Output frames whose read position still has the frames it needs after it.
	const span = source.frames - FRAMES_AFTER_READ - start;
	const outputFrames = span > 0 ? Math.max(0, Math.ceil(span / ratio)) : 0;
	const output = new Float32Array(outputFrames * channels);
	interpolateInto(output, source, channels, start, ratio);

	// Carry continuity: the next packet's virtual input begins with this one's
	// final frames, and reads on from the second of them.
	state.phase = Math.max(
		0,
		start + outputFrames * ratio - (source.frames - FRAMES_AFTER_READ),
	);
	state.tail = lastFrames(source, channels);

	return output;
}

/**
 * Ends correction: plays the packet out to its last frame exactly, stretching it
 * by under a sample to land there, so the next packet can follow untouched.
 */
export function finishResampling(
	state: MicroResamplerState,
	input: Float32Array,
	channels: number,
): Float32Array {
	const source = createVirtualInput(state, input, channels);
	const start = source.tailFrames > 0 ? 1 + state.phase : state.phase;
	const span = source.frames - 1 - start;
	const stepsToLastFrame = Math.max(1, Math.ceil(span));
	const output = new Float32Array((stepsToLastFrame + 1) * channels);
	interpolateInto(output, source, channels, start, span / stepsToLastFrame);

	state.phase = 0;
	state.tail = null;
	state.engaged = false;
	return output;
}

interface VirtualInput {
	tailFrames: number;
	frames: number;
	read(frame: number, channel: number): number;
}

function createVirtualInput(
	{ tail }: MicroResamplerState,
	input: Float32Array,
	channels: number,
): VirtualInput {
	const carried = tail?.length ?? 0;
	const tailFrames = carried / channels;
	const frames = tailFrames + input.length / channels;
	return {
		tailFrames,
		frames,
		read(frame, channel) {
			const clamped = Math.min(frames - 1, Math.max(0, frame));
			const sample = clamped * channels + channel;
			return sample < carried
				? (tail as Float32Array)[sample]
				: input[sample - carried];
		},
	};
}

function interpolateInto(
	output: Float32Array,
	source: VirtualInput,
	channels: number,
	start: number,
	step: number,
) {
	const outputFrames = output.length / channels;
	for (let k = 0; k < outputFrames; k++) {
		const position = start + k * step;
		const frame = Math.floor(position);
		const fraction = position - frame;
		for (let ch = 0; ch < channels; ch++) {
			output[k * channels + ch] = catmullRom(
				source.read(frame - 1, ch),
				source.read(frame, ch),
				source.read(frame + 1, ch),
				source.read(frame + 2, ch),
				fraction,
			);
		}
	}
}

function catmullRom(
	before: number,
	from: number,
	to: number,
	after: number,
	t: number,
): number {
	const slope = to - before;
	const curve = 2 * before - 5 * from + 4 * to - after;
	const cubic = 3 * (from - to) + after - before;
	return from + 0.5 * t * (slope + t * (curve + t * cubic));
}

function lastFrames(source: VirtualInput, channels: number): Float32Array {
	const kept = Math.min(TAIL_FRAMES, source.frames);
	const frames = new Float32Array(kept * channels);
	for (let frame = 0; frame < kept; frame++) {
		for (let ch = 0; ch < channels; ch++) {
			frames[frame * channels + ch] = source.read(
				source.frames - kept + frame,
				ch,
			);
		}
	}
	return frames;
}
