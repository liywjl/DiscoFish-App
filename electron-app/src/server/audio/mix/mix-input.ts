import { ArrivalPace } from "../arrival-pace";
import { CHANNELS, SAMPLE_RATE } from "../audio-config";
import { SampleQueue } from "./sample-queue";

export const MIX_CHUNK_FLOATS = 1920; // 20ms of stereo at 48 kHz
export const STALE_INPUT_MS = 200;
// 500ms per input: a host that stalls finds up to about 320ms waiting in each
// Linux recorder's pipe.
const MAX_QUEUED_FLOATS = SAMPLE_RATE * CHANNELS * 0.5;
// Longer than any stall whose waiting audio still carries on where it stopped.
const LONGEST_BRIDGED_QUIET_MS = 1000;

type Comeback = {
	queuedBefore: number;
	missing: number;
};

type MixProgress = {
	lastMixedAtMs: number | null;
	longestOtherQueue: number;
};

export function isLiveAt(heardAtMs: number, nowMs: number): boolean {
	return nowMs - heardAtMs < STALE_INPUT_MS;
}

export class MixInput {
	private readonly queue = new SampleQueue(MAX_QUEUED_FLOATS);
	private readonly chunk = new Float32Array(MIX_CHUNK_FLOATS);
	private readonly pace: ArrivalPace;
	private comeback: Comeback | null = null;

	constructor(private heardAtMs: number) {
		this.pace = new ArrivalPace(heardAtMs);
	}

	get lastHeardAtMs(): number {
		return this.heardAtMs;
	}

	get queuedFloats(): number {
		return this.queue.length;
	}

	get hasChunk(): boolean {
		return this.queue.length >= MIX_CHUNK_FLOATS;
	}

	get isComingBack(): boolean {
		return this.comeback !== null;
	}

	isLive(nowMs: number): boolean {
		return isLiveAt(this.heardAtMs, nowMs);
	}

	receive(samples: Float32Array, nowMs: number, progress: MixProgress) {
		this.noteArrival(samples, nowMs, progress.longestOtherQueue);
		if (this.holdsOnlyOldAudio(nowMs, progress.lastMixedAtMs))
			this.queue.clear();
		this.heardAtMs = nowMs;
		this.queue.push(samples);
	}

	readChunk(): Float32Array {
		this.queue.read(this.chunk);
		return this.chunk;
	}

	dropOldest(floats: number) {
		this.queue.dropOldest(floats);
	}

	// An input the mix waited on either stalled, and delivers its backlog in a
	// burst, or lost that audio, as when a player reopens its stream, and carries
	// on at real-time pace. A recorder period can itself come as a few packets at
	// once, so the mix waits until the input's packets come at real-time pace
	// again, and fills what the burst didn't bring with silence rather than
	// cutting the other inputs to match.
	private noteArrival(
		samples: Float32Array,
		nowMs: number,
		longestOtherQueue: number,
	) {
		const arrival = this.pace.note(samples.length / CHANNELS, nowMs);
		if (this.comeback) {
			if (arrival.isRealTimePace) this.finishComeback(this.comeback);
			return;
		}
		const isMixWaiting =
			!this.hasChunk && longestOtherQueue >= MIX_CHUNK_FLOATS;
		if (arrival.followsGap && isMixWaiting) {
			this.comeback = {
				queuedBefore: this.queue.length,
				missing: longestOtherQueue - this.queue.length,
			};
		}
	}

	private finishComeback({ queuedBefore, missing }: Comeback) {
		this.comeback = null;
		const delivered = this.queue.length - queuedBefore;
		const shortfall = missing - delivered;
		// Each input's packets cut its audio at their own points, so even a whole
		// backlog can come up to one packet short of the others.
		if (shortfall > MIX_CHUNK_FLOATS)
			this.queue.insertSilence(queuedBefore, shortfall);
	}

	// Less than a mix chunk of an input is left over when it stops. If the mix
	// went on without it, or it was away longer than a stall, that is the end of
	// what it played before (the last track, the paused song) and would play ahead
	// of whatever it brings back.
	private holdsOnlyOldAudio(nowMs: number, lastMixedAtMs: number | null) {
		if (this.queue.length === 0) return false;
		const mixWentOnWithoutIt =
			lastMixedAtMs !== null &&
			lastMixedAtMs - this.heardAtMs >= STALE_INPUT_MS;
		const wasAwayLongerThanAStall =
			nowMs - this.heardAtMs > LONGEST_BRIDGED_QUIET_MS;
		return mixWentOnWithoutIt || wasAwayLongerThanAStall;
	}
}
