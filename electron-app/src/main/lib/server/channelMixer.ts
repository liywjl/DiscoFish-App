// Server-side mixer for channels that combine multiple input streams.
//
// Problem it solves: when a channel has >1 input, the helper produces an
// independent frame per source. If the server forwards those frames as-is,
// the listener's audio pipeline concatenates them chronologically and you
// hear 10ms of source A, then 10ms of source B, then A, then B — perceived
// as severe chopping rather than a mix.
//
// Approach: per-channel, buffer incoming samples per stream in a fixed-size
// ring buffer. Whenever every *live* stream has at least one mix
// chunk's worth of data, pop a chunk from each, sum element-wise, soft-clip,
// and emit. A stream is considered live if it produced a frame within
// STALE_STREAM_MS — this prevents a silent/closed source from stalling the
// mixer forever. Buffers are capped at MAX_BUFFER_FLOATS to bound memory
// in case one stream runs ahead.

export const MIX_CHUNK_FLOATS = 1920; // 20ms of stereo at 48 kHz
const STALE_STREAM_MS = 200;
// Every input quiet at once: the host stopped reading, or every app paused.
const WHOLE_MIX_QUIET_MS = 100;
// 500ms per stream: a host that stalls finds up to about 320ms waiting in each
// Linux recorder's pipe.
const MAX_BUFFER_FLOATS = 48_000 * 2 * 0.5;
// Longer than any stall whose waiting audio still carries on where it stopped.
const LONGEST_BRIDGED_QUIET_MS = 1000;
const FLOATS_PER_MS = (48_000 * 2) / 1000;
const PAUSE_MS = 50;
const MAX_INPUT_SKEW_FLOATS = 48_000 * 2 * 0.06; // 60ms between live inputs

interface StreamBuffer {
	samples: Float32Array;
	readPosition: number;
	length: number;
	lastFrameAt: number;
	chunk: Float32Array;
	floatsBeforeReturn: number | null;
	floatsMissingAtReturn: number;
	burstFloats: number;
	recentBurstFloats: number[];
}

export interface ChannelMixState {
	streams: Map<string, StreamBuffer>;
	lastMixedAt: number | null;
	inputsSkewedSinceMs: number | null;
}

export function createChannelMixState(): ChannelMixState {
	return { streams: new Map(), lastMixedAt: null, inputsSkewedSinceMs: null };
}

function createStreamBuffer(): StreamBuffer {
	return {
		samples: new Float32Array(MAX_BUFFER_FLOATS),
		readPosition: 0,
		length: 0,
		lastFrameAt: 0,
		chunk: new Float32Array(MIX_CHUNK_FLOATS),
		floatsBeforeReturn: null,
		floatsMissingAtReturn: 0,
		burstFloats: 0,
		recentBurstFloats: [],
	};
}

function dropOldest(buffer: StreamBuffer, floats: number) {
	if (floats <= 0) return;
	const dropped = Math.min(floats, buffer.length);
	buffer.readPosition = (buffer.readPosition + dropped) % MAX_BUFFER_FLOATS;
	buffer.length -= dropped;
}

function writeWrapped(buffer: StreamBuffer, samples: Float32Array) {
	const writePosition =
		(buffer.readPosition + buffer.length) % MAX_BUFFER_FLOATS;
	const untilEnd = Math.min(samples.length, MAX_BUFFER_FLOATS - writePosition);
	buffer.samples.set(samples.subarray(0, untilEnd), writePosition);
	buffer.samples.set(samples.subarray(untilEnd), 0);
	buffer.length += samples.length;
}

function copyWrapped(
	buffer: StreamBuffer,
	offset: number,
	target: Float32Array,
) {
	const start = (buffer.readPosition + offset) % MAX_BUFFER_FLOATS;
	const untilEnd = Math.min(target.length, MAX_BUFFER_FLOATS - start);
	target.set(buffer.samples.subarray(start, start + untilEnd));
	target.set(buffer.samples.subarray(0, target.length - untilEnd), untilEnd);
}

function insertSilence(buffer: StreamBuffer, offset: number, floats: number) {
	if (floats <= 0) return;
	const after = new Float32Array(buffer.length - offset);
	copyWrapped(buffer, offset, after);
	buffer.length = offset;
	writeWrapped(buffer, new Float32Array(floats));
	writeWrapped(buffer, after);
}

function readWrapped(buffer: StreamBuffer, target: Float32Array) {
	copyWrapped(buffer, 0, target);
	dropOldest(buffer, target.length);
}

export function pushSamples(
	state: ChannelMixState,
	streamId: string,
	samples: Float32Array,
	now = Date.now(),
): void {
	let buffer = state.streams.get(streamId);
	if (buffer) {
		noteArrival(state, buffer, samples.length, now);
	} else {
		buffer = createStreamBuffer();
		state.streams.set(streamId, buffer);
	}
	if (holdsOnlyOldAudio(state, buffer, now)) dropOldest(buffer, buffer.length);
	buffer.lastFrameAt = now;

	// Bound the buffer so a fast producer can't outpace emission forever.
	const kept = samples.subarray(
		Math.max(0, samples.length - MAX_BUFFER_FLOATS),
	);
	dropOldest(buffer, buffer.length + kept.length - MAX_BUFFER_FLOATS);
	writeWrapped(buffer, kept);
}

// Whole mix chunks of one input's audio still waiting in the mix. An input
// that has gone quiet holds only the end of what it played before it stopped.
export function takeBufferedChunks(
	state: ChannelMixState,
	streamId: string,
	now = Date.now(),
): Float32Array[] {
	const buffer = state.streams.get(streamId);
	const chunks: Float32Array[] = [];
	if (!buffer || !isLive(buffer, now)) return chunks;
	while (buffer.length >= MIX_CHUNK_FLOATS) {
		const chunk = new Float32Array(MIX_CHUNK_FLOATS);
		readWrapped(buffer, chunk);
		chunks.push(chunk);
	}
	return chunks;
}

export function bufferedFloats(
	state: ChannelMixState,
	streamId: string,
): number {
	return state.streams.get(streamId)?.length ?? 0;
}

export function totalBufferedFloats(state: ChannelMixState): number {
	let total = 0;
	for (const buffer of state.streams.values()) total += buffer.length;
	return total;
}

export function isWholeMixQuiet(state: ChannelMixState, now = Date.now()) {
	if (state.streams.size === 0) return false;
	for (const buffer of state.streams.values()) {
		if (now - buffer.lastFrameAt < WHOLE_MIX_QUIET_MS) return false;
	}
	return true;
}

// A host stall silences every input at the same moment, within one packet of
// each other, so these are the inputs whose waiting audio is on its way when the
// mix comes back from quiet.
const QUIET_TOGETHER_MS = 30;

export function inputsQuietTogether(state: ChannelMixState): string[] {
	let lastHeardAt = 0;
	for (const buffer of state.streams.values())
		lastHeardAt = Math.max(lastHeardAt, buffer.lastFrameAt);
	const inputs: string[] = [];
	for (const [streamId, buffer] of state.streams) {
		if (lastHeardAt - buffer.lastFrameAt < QUIET_TOGETHER_MS)
			inputs.push(streamId);
	}
	return inputs;
}

export function hasArrivedSince(
	state: ChannelMixState,
	streamId: string,
	sinceMs: number,
): boolean {
	const buffer = state.streams.get(streamId);
	return buffer !== undefined && buffer.lastFrameAt >= sinceMs;
}

function isLive(buffer: StreamBuffer, now: number) {
	return now - buffer.lastFrameAt < STALE_STREAM_MS;
}

// An input that is playing, but not into this mix, as when it played alone in
// the channel before another input was added. The mix waits for its next
// packet rather than playing the other input alone in its place, and drops
// what it left in the mix before.
export function notePlayingElsewhere(
	state: ChannelMixState,
	streamId: string,
	heardAt: number,
	now = Date.now(),
): void {
	const isPlaying = now - heardAt < STALE_STREAM_MS;
	const buffer = state.streams.get(streamId);
	if (!isPlaying || (buffer && isLive(buffer, now))) return;
	const joining = createStreamBuffer();
	joining.lastFrameAt = heardAt;
	state.streams.set(streamId, joining);
}

// Inputs that go quiet at the same moment, as a stall or a graph change leaves
// them, are given up on together. Otherwise one with audio left over plays it
// with the continuing inputs as the first goes stale, and the waiting audio
// behind it follows a packet later, which reads downstream as a pause.
function wentQuietWithStaleInput(
	state: ChannelMixState,
	buffer: StreamBuffer,
	now: number,
) {
	for (const other of state.streams.values()) {
		if (other === buffer || isLive(other, now)) continue;
		const stoppedTogether =
			Math.abs(other.lastFrameAt - buffer.lastFrameAt) < QUIET_TOGETHER_MS;
		if (stoppedTogether) return true;
	}
	return false;
}

function isMixingFor(
	state: ChannelMixState,
	buffer: StreamBuffer,
	now: number,
) {
	if (!isLive(buffer, now)) return false;
	const isEmpty = buffer.length < MIX_CHUNK_FLOATS;
	return !(isEmpty && wentQuietWithStaleInput(state, buffer, now));
}

// Less than a mix chunk of an input is left over when it stops. If the mix went
// on without it, or it was away longer than a stall, that is the end of what it
// played before (the last track, the paused song) and would play ahead of
// whatever it brings back.
function holdsOnlyOldAudio(
	state: ChannelMixState,
	buffer: StreamBuffer,
	now: number,
) {
	if (buffer.length === 0) return false;
	const mixWentOnWithoutIt =
		state.lastMixedAt !== null &&
		state.lastMixedAt - buffer.lastFrameAt >= STALE_STREAM_MS;
	const wasAwayLongerThanAStall =
		now - buffer.lastFrameAt > LONGEST_BRIDGED_QUIET_MS;
	return mixWentOnWithoutIt || wasAwayLongerThanAStall;
}

function longestOtherLiveLength(
	state: ChannelMixState,
	buffer: StreamBuffer,
	now: number,
) {
	let longest = 0;
	for (const other of state.streams.values()) {
		if (other !== buffer && isLive(other, now))
			longest = Math.max(longest, other.length);
	}
	return longest;
}

function isMixWaitingFor(
	state: ChannelMixState,
	buffer: StreamBuffer,
	now: number,
) {
	return (
		buffer.length < MIX_CHUNK_FLOATS &&
		longestOtherLiveLength(state, buffer, now) >= MIX_CHUNK_FLOATS
	);
}

// An input the mix waited on either stalled, and delivers its backlog in a
// burst, or lost that audio, as when a player reopens its stream, and carries on
// at real-time pace. A recorder period can itself come as a few packets at once,
// so the mix waits until the input's packets come at real-time pace again, and
// fills what the burst didn't bring with silence rather than cutting the other
// inputs to match.
function noteArrival(
	state: ChannelMixState,
	buffer: StreamBuffer,
	floats: number,
	now: number,
) {
	const packetMs = floats / FLOATS_PER_MS;
	const sinceLastFrameMs = now - buffer.lastFrameAt;
	const isArrivingAtOnce = sinceLastFrameMs < packetMs / 2;
	noteBurst(buffer, floats, !isArrivingAtOnce);
	const floatsBeforeReturn = buffer.floatsBeforeReturn;
	if (floatsBeforeReturn !== null) {
		if (isArrivingAtOnce) return;
		buffer.floatsBeforeReturn = null;
		fillLostAudioWithSilence(buffer, floatsBeforeReturn);
		return;
	}
	const hasPaused =
		sinceLastFrameMs > Math.max(packetMs, recorderPeriodMs(buffer)) + PAUSE_MS;
	if (hasPaused && isMixWaitingFor(state, buffer, now)) {
		buffer.floatsBeforeReturn = buffer.length;
		buffer.floatsMissingAtReturn =
			longestOtherLiveLength(state, buffer, now) - buffer.length;
	}
}

// Enough of an input's latest bursts to have seen its recorder's whole period
// however the packets fall across periods.
const RECENT_BURSTS = 8;

// A recorder hands over each period at once, so an input's packets arrive in
// bursts as large as its period: nine packets every 171ms with an 8192-frame
// quantum. Waiting that long is its normal pace, not a pause.
function noteBurst(buffer: StreamBuffer, floats: number, startsBurst: boolean) {
	if (startsBurst) {
		buffer.recentBurstFloats.push(buffer.burstFloats);
		if (buffer.recentBurstFloats.length > RECENT_BURSTS)
			buffer.recentBurstFloats.shift();
		buffer.burstFloats = 0;
	}
	buffer.burstFloats += floats;
}

function recorderPeriodMs(buffer: StreamBuffer) {
	return Math.max(...buffer.recentBurstFloats, 0) / FLOATS_PER_MS;
}

function fillLostAudioWithSilence(buffer: StreamBuffer, gapAt: number) {
	const floatsDelivered = buffer.length - gapAt;
	const shortfall = buffer.floatsMissingAtReturn - floatsDelivered;
	// Each input's packets cut its audio at their own points, so even a whole
	// backlog can come up to one packet short of the others.
	if (shortfall > MIX_CHUNK_FLOATS) insertSilence(buffer, gapAt, shortfall);
}

function isBackAfterPause(buffer: StreamBuffer) {
	return buffer.floatsBeforeReturn !== null;
}

// Returns null if no chunk can be emitted yet. Callers should invoke this
// repeatedly (e.g. in a while loop) after each push to drain any backlog.
export function tryEmitMixed(
	state: ChannelMixState,
	activeStreamIds: readonly string[],
	now = Date.now(),
	processMix: (sources: Float32Array[]) => Float32Array = mixSamples,
): Float32Array | null {
	const live: StreamBuffer[] = [];
	for (const streamId of activeStreamIds) {
		const buffer = state.streams.get(streamId);
		if (buffer && isMixingFor(state, buffer, now)) live.push(buffer);
	}
	if (live.length === 0) return null;
	if (live.some(isBackAfterPause)) return null;
	if (live.some((buffer) => buffer.length < MIX_CHUNK_FLOATS)) return null;
	realignInputs(state, live, now);

	const chunks = live.map((buffer) => {
		readWrapped(buffer, buffer.chunk);
		return buffer.chunk;
	});
	state.lastMixedAt = now;
	return processMix(chunks);
}

// A hiccup on one input leaves the others buffered, and since all inputs then
// run at the same speed that delay would stay for the rest of the session. An
// input that is only stalled delivers its backlog and closes the gap by itself,
// so wait to see that the skew has lasted before dropping anything.
function realignInputs(
	state: ChannelMixState,
	live: StreamBuffer[],
	now: number,
) {
	const lengths = live.map((buffer) => buffer.length);
	const shortest = Math.min(...lengths);
	if (Math.max(...lengths) - shortest <= MAX_INPUT_SKEW_FLOATS) {
		state.inputsSkewedSinceMs = null;
		return;
	}
	state.inputsSkewedSinceMs ??= now;
	if (now - state.inputsSkewedSinceMs < STALE_STREAM_MS) return;
	for (const buffer of live) {
		dropOldest(buffer, buffer.length - shortest - MAX_INPUT_SKEW_FLOATS);
	}
	state.inputsSkewedSinceMs = null;
}

export function mixSamples(sources: Float32Array[]): Float32Array {
	const size = sources[0]?.length ?? 0;
	const mixed = new Float32Array(size);
	for (const source of sources) {
		if (source.length !== size)
			throw new Error("Mix sources must have equal lengths");
		for (let i = 0; i < size; i++) mixed[i] += source[i];
	}
	const gain = getMixHeadroomGain(sources.length);
	for (let i = 0; i < size; i++) mixed[i] = limitSample(mixed[i] * gain);
	return mixed;
}

export function getMixHeadroomGain(liveSourceCount: number): number {
	if (!Number.isFinite(liveSourceCount) || liveSourceCount <= 1) return 1;
	return 1 / Math.sqrt(liveSourceCount);
}

export function limitSample(sample: number): number {
	if (!Number.isFinite(sample)) return 0;
	if (sample > 1) return 1;
	if (sample < -1) return -1;
	return sample;
}

export function forgetStream(state: ChannelMixState, streamId: string): void {
	state.streams.delete(streamId);
}

export function forgetStreamsOutside(
	state: ChannelMixState,
	streamIds: readonly string[],
): void {
	const kept = new Set(streamIds);
	for (const streamId of [...state.streams.keys()]) {
		if (!kept.has(streamId)) forgetStream(state, streamId);
	}
}
