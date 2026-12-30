import { expect, it } from "vitest";
import {
	createChannelMixState,
	pushSamples,
	tryEmitMixed,
} from "./channelMixer";

const PACKET_FLOATS = 960; // 10ms of stereo at 48kHz

function tonePacket(hz: number, startFrame: number, amplitude = 0.25) {
	const samples = new Float32Array(PACKET_FLOATS);
	for (let i = 0; i < PACKET_FLOATS / 2; i++) {
		const v =
			amplitude * Math.sin((2 * Math.PI * hz * (startFrame + i)) / 48000);
		samples[i * 2] = v;
		samples[i * 2 + 1] = v;
	}
	return samples;
}

function amplitudeAt(interleaved: Float32Array, hz: number) {
	const c = 2 * Math.cos((2 * Math.PI * hz) / 48000);
	const frames = interleaved.length / 2;
	let s1 = 0;
	let s2 = 0;
	for (let i = 0; i < frames; i++) {
		const s0 = interleaved[i * 2] + c * s1 - s2;
		s2 = s1;
		s1 = s0;
	}
	return (2 / frames) * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2));
}

function concat(chunks: Float32Array[]) {
	const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
	let at = 0;
	for (const chunk of chunks) {
		out.set(chunk, at);
		at += chunk.length;
	}
	return out;
}

// An idle browser tab sends silence into the mix while a player in the same
// channel closes its stream after one track and opens another for the next.
function mixWithTrackChange({ gapMs }: { gapMs: number }) {
	const state = createChannelMixState();
	const ids = ["idle-tab", "player"];
	const output: Float32Array[] = [];
	let now = 1_000;
	let frame = 0;
	const tick = (playerPacket: Float32Array | null) => {
		pushSamples(state, "idle-tab", new Float32Array(PACKET_FLOATS), now);
		if (playerPacket) pushSamples(state, "player", playerPacket, now);
		for (let mixed = tryEmitMixed(state, ids, now); mixed; ) {
			output.push(mixed);
			mixed = tryEmitMixed(state, ids, now);
		}
		now += 10;
		frame += PACKET_FLOATS / 2;
	};
	// The first track ends on an odd packet, so half a mix chunk of it is left.
	for (let p = 0; p < 51; p++) tick(tonePacket(900, frame));
	for (let p = 0; p < gapMs / 10; p++) tick(null);
	const nextTrackStartsAt = output.length;
	for (let p = 0; p < 20; p++) tick(tonePacket(1100, frame));
	return concat(output.slice(nextTrackStartsAt));
}

it("starts the next track without the end of the last one when a player reopens its stream in a mixed channel", () => {
	const afterGap = mixWithTrackChange({ gapMs: 400 });

	expect(amplitudeAt(afterGap.subarray(0, 960), 900)).toBeLessThan(0.01);
	expect(amplitudeAt(afterGap.subarray(1920, 3840), 1100)).toBeGreaterThan(0.1);
});

// Both apps stop at the same moment; later one comes back, here as the silence
// of a browser tab's idle stream, or after a host stall with what it held.
function mixAfterWholeMixQuiet({ quietMs }: { quietMs: number }) {
	const state = createChannelMixState();
	const ids = ["tab", "player"];
	const output: Float32Array[] = [];
	let now = 1_000;
	let frame = 0;
	const drain = () => {
		for (let mixed = tryEmitMixed(state, ids, now); mixed; ) {
			output.push(mixed);
			mixed = tryEmitMixed(state, ids, now);
		}
	};
	for (let p = 0; p < 51; p++) {
		pushSamples(state, "tab", tonePacket(700, frame), now);
		pushSamples(state, "player", tonePacket(900, frame), now);
		drain();
		now += 10;
		frame += PACKET_FLOATS / 2;
	}
	now += quietMs;
	const returnsAt = output.length;
	for (let p = 0; p < 20; p++) {
		pushSamples(state, "tab", tonePacket(700, frame), now);
		pushSamples(state, "player", tonePacket(900, frame), now);
		drain();
		now += 10;
		frame += PACKET_FLOATS / 2;
	}
	return { output, returnsAt };
}

it("plays nothing old when a mixed channel comes back half a minute after every input stopped", () => {
	const state = createChannelMixState();
	const ids = ["tab", "player"];
	let now = 1_000;
	let frame = 0;
	for (let p = 0; p < 51; p++) {
		pushSamples(state, "tab", tonePacket(700, frame), now);
		pushSamples(state, "player", tonePacket(900, frame), now);
		while (tryEmitMixed(state, ids, now));
		now += 10;
		frame += PACKET_FLOATS / 2;
	}
	now += 30_000;
	const output: Float32Array[] = [];
	for (let p = 0; p < 10; p++) {
		pushSamples(state, "tab", new Float32Array(PACKET_FLOATS), now);
		for (let mixed = tryEmitMixed(state, ids, now); mixed; ) {
			output.push(mixed);
			mixed = tryEmitMixed(state, ids, now);
		}
		now += 10;
	}
	const comeBack = concat(output);
	expect(comeBack.length).toBeGreaterThan(0);
	expect(Math.max(...comeBack.map(Math.abs))).toBeLessThan(0.01);
});

it("keeps what each input held across a short stall of the whole mix", () => {
	const { output, returnsAt } = mixAfterWholeMixQuiet({ quietMs: 300 });
	const first = output[returnsAt];
	expect(amplitudeAt(first, 700)).toBeGreaterThan(0.1);
	expect(amplitudeAt(first, 900)).toBeGreaterThan(0.1);
	const all = concat(output);
	const expectedChunks = (71 * PACKET_FLOATS) / 1920;
	expect(all.length / 1920).toBe(Math.floor(expectedChunks));
});
