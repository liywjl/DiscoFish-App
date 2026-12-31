import { isLiveAt, MixInput, STALE_INPUT_MS } from "./mix-input";

// Every input quiet at once: the host stopped reading, or every app paused.
const WHOLE_MIX_QUIET_MS = 100;
// A host stall silences every input at the same moment, within one packet of
// each other, so these are the inputs whose waiting audio is on its way when the
// mix comes back from quiet.
const QUIET_TOGETHER_MS = 30;
const MAX_INPUT_SKEW_FLOATS = 48_000 * 2 * 0.06; // 60ms between live inputs

export type MixSources = (sources: Float32Array[]) => Float32Array;

// Forwarding each input's packets as they come would play 10ms of one app, then
// 10ms of the other. Instead each input queues here, and once every live input
// has a chunk they are mixed into one. An input that stops sending stops being
// live, so a paused or closed app never holds up the others.
export class ChannelMix {
	private readonly inputs = new Map<string, MixInput>();
	private lastMixedAtMs: number | null = null;
	private skewedSinceMs: number | null = null;

	constructor(private readonly mixSources: MixSources) {}

	get queuedFloats(): number {
		let total = 0;
		for (const input of this.inputs.values()) total += input.queuedFloats;
		return total;
	}

	queuedFloatsOf(streamId: string): number {
		return this.inputs.get(streamId)?.queuedFloats ?? 0;
	}

	add(streamId: string, samples: Float32Array, nowMs: number) {
		let input = this.inputs.get(streamId);
		if (!input) {
			input = new MixInput(nowMs);
			this.inputs.set(streamId, input);
		}
		input.receive(samples, nowMs, {
			lastMixedAtMs: this.lastMixedAtMs,
			longestOtherQueue: this.longestOtherQueue(input, nowMs),
		});
	}

	// An input that is playing, but not into this mix, as when it played alone in
	// the channel before another input was added. The mix waits for its next
	// packet rather than playing the other input alone in its place, and drops
	// what it left in the mix before.
	notePlayingElsewhere(streamId: string, heardAtMs: number, nowMs: number) {
		const isAlreadyMixed = this.inputs.get(streamId)?.isLive(nowMs) ?? false;
		if (isAlreadyMixed || !isLiveAt(heardAtMs, nowMs)) return;
		this.inputs.set(streamId, new MixInput(heardAtMs));
	}

	// Null until every live input has a chunk. Call it until then after each
	// packet, to play a whole backlog.
	nextChunk(
		activeStreamIds: readonly string[],
		nowMs: number,
	): Float32Array | null {
		const live = this.liveInputs(activeStreamIds, nowMs);
		const isReady =
			live.length > 0 &&
			live.every((input) => input.hasChunk && !input.isComingBack);
		if (!isReady) return null;
		this.realign(live, nowMs);
		this.lastMixedAtMs = nowMs;
		return this.mixSources(live.map((input) => input.readChunk()));
	}

	// Whole chunks of one input's audio still waiting in the mix. An input that
	// has gone quiet holds only the end of what it played before it stopped.
	takeRemaining(streamId: string, nowMs: number): Float32Array[] {
		const input = this.inputs.get(streamId);
		const chunks: Float32Array[] = [];
		if (!input?.isLive(nowMs)) return chunks;
		while (input.hasChunk) chunks.push(input.readChunk().slice());
		return chunks;
	}

	isQuiet(nowMs: number): boolean {
		if (this.inputs.size === 0) return false;
		return nowMs - this.lastHeardAtMs() >= WHOLE_MIX_QUIET_MS;
	}

	inputsQuietTogether(): string[] {
		const lastHeardAtMs = this.lastHeardAtMs();
		return [...this.inputs]
			.filter(
				([, input]) => lastHeardAtMs - input.lastHeardAtMs < QUIET_TOGETHER_MS,
			)
			.map(([streamId]) => streamId);
	}

	hasHeardSince(streamId: string, sinceMs: number): boolean {
		const input = this.inputs.get(streamId);
		return input !== undefined && input.lastHeardAtMs >= sinceMs;
	}

	forget(streamId: string) {
		this.inputs.delete(streamId);
	}

	keepOnly(streamIds: readonly string[]) {
		for (const streamId of [...this.inputs.keys()]) {
			if (!streamIds.includes(streamId)) this.forget(streamId);
		}
	}

	private lastHeardAtMs(): number {
		let latest = Number.NEGATIVE_INFINITY;
		for (const input of this.inputs.values())
			latest = Math.max(latest, input.lastHeardAtMs);
		return latest;
	}

	private longestOtherQueue(input: MixInput, nowMs: number): number {
		let longest = 0;
		for (const other of this.inputs.values()) {
			if (other !== input && other.isLive(nowMs))
				longest = Math.max(longest, other.queuedFloats);
		}
		return longest;
	}

	private liveInputs(activeStreamIds: readonly string[], nowMs: number) {
		const live: MixInput[] = [];
		for (const streamId of activeStreamIds) {
			const input = this.inputs.get(streamId);
			if (input && this.isMixingFor(input, nowMs)) live.push(input);
		}
		return live;
	}

	private isMixingFor(input: MixInput, nowMs: number): boolean {
		if (!input.isLive(nowMs)) return false;
		return input.hasChunk || !this.stoppedWithStaleInput(input, nowMs);
	}

	// Inputs that go quiet at the same moment, as a stall or a graph change leaves
	// them, are given up on together. Otherwise one with audio left over plays it
	// with the continuing inputs as the first goes stale, and the waiting audio
	// behind it follows a packet later, which reads downstream as a pause.
	private stoppedWithStaleInput(input: MixInput, nowMs: number): boolean {
		for (const other of this.inputs.values()) {
			if (other === input || other.isLive(nowMs)) continue;
			const stoppedApartMs = Math.abs(
				other.lastHeardAtMs - input.lastHeardAtMs,
			);
			if (stoppedApartMs < QUIET_TOGETHER_MS) return true;
		}
		return false;
	}

	// A hiccup on one input leaves the others queued, and since all inputs then
	// run at the same speed that delay would stay for the rest of the session. An
	// input that is only stalled delivers its backlog and closes the gap by
	// itself, so wait to see that the skew has lasted before dropping anything.
	private realign(live: MixInput[], nowMs: number) {
		const queues = live.map((input) => input.queuedFloats);
		const shortest = Math.min(...queues);
		if (Math.max(...queues) - shortest <= MAX_INPUT_SKEW_FLOATS) {
			this.skewedSinceMs = null;
			return;
		}
		this.skewedSinceMs ??= nowMs;
		if (nowMs - this.skewedSinceMs < STALE_INPUT_MS) return;
		for (const input of live)
			input.dropOldest(input.queuedFloats - shortest - MAX_INPUT_SKEW_FLOATS);
		this.skewedSinceMs = null;
	}
}
