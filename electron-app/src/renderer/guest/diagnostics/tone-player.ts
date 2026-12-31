import { type PcmFormat, readInterleavedPcm } from "../playback/pcm-playback";
import {
	createSourceScheduler,
	type SourceScheduler,
} from "../playback/source-scheduler";

export const DIAGNOSTIC_TONE_GAIN = 0.12;
const DIRECT_PCM_LEAD_SECONDS = 0.05;
const LOCAL_TONE_MAX_FADE_SECONDS = 0.035;
const LOCAL_TONE_STOP_FADE_SECONDS = 0.03;
const SILENT_GAIN = 0.0001;

interface ToneOutput {
	sampleRate: number;
	ctx: AudioContext;
	gain: GainNode;
	scheduler: SourceScheduler;
}

interface LocalTone {
	oscillator: OscillatorNode;
	gain: GainNode;
}

export interface TonePlayer {
	open(sampleRate: number): Promise<void>;
	playOscillator(frequencyHz: number, durationMs: number): void;
	restartPcm(): void;
	schedulePcm(data: ArrayBuffer, format: PcmFormat): void;
	stop(): void;
	close(): void;
}

function createOutput(sampleRate: number): ToneOutput {
	const AudioContextCtor =
		window.AudioContext ||
		(window as unknown as { webkitAudioContext: typeof AudioContext })
			.webkitAudioContext;
	const ctx = new AudioContextCtor({ sampleRate });
	const gain = ctx.createGain();
	gain.gain.value = 1;
	gain.connect(ctx.destination);
	const scheduler = createSourceScheduler(ctx, gain);
	return { sampleRate, ctx, gain, scheduler };
}

function isInvalidStateError(error: unknown) {
	return error instanceof DOMException && error.name === "InvalidStateError";
}

function releaseLocalTone({ oscillator, gain }: LocalTone) {
	oscillator.onended = null;
	try {
		oscillator.stop();
	} catch (error) {
		if (!isInvalidStateError(error)) throw error;
	}
	oscillator.disconnect();
	gain.disconnect();
}

function fadeOutLocalTone({ oscillator, gain }: LocalTone) {
	const now = oscillator.context.currentTime;
	try {
		gain.gain.cancelScheduledValues(now);
		gain.gain.setValueAtTime(gain.gain.value, now);
		gain.gain.linearRampToValueAtTime(
			SILENT_GAIN,
			now + LOCAL_TONE_STOP_FADE_SECONDS,
		);
		oscillator.stop(now + LOCAL_TONE_STOP_FADE_SECONDS + 0.01);
	} catch {
		gain.disconnect();
	}
}

function startLocalTone(
	output: ToneOutput,
	frequencyHz: number,
	durationMs: number,
): LocalTone {
	const { ctx } = output;
	const oscillator = ctx.createOscillator();
	const gain = ctx.createGain();
	const durationSeconds = durationMs / 1000;
	const fadeSeconds = Math.min(
		LOCAL_TONE_MAX_FADE_SECONDS,
		durationSeconds / 4,
	);
	const sustainEnd = Math.max(fadeSeconds, durationSeconds - fadeSeconds);
	oscillator.type = "sine";
	oscillator.frequency.value = frequencyHz;
	oscillator.connect(gain);
	gain.connect(output.gain);
	const now = ctx.currentTime;
	gain.gain.setValueAtTime(SILENT_GAIN, now);
	gain.gain.linearRampToValueAtTime(DIAGNOSTIC_TONE_GAIN, now + fadeSeconds);
	gain.gain.setValueAtTime(DIAGNOSTIC_TONE_GAIN, now + sustainEnd);
	gain.gain.linearRampToValueAtTime(SILENT_GAIN, now + durationSeconds);
	oscillator.start(now);
	oscillator.stop(now + durationSeconds + 0.02);
	return { oscillator, gain };
}

export function createTonePlayer(): TonePlayer {
	let output: ToneOutput | null = null;
	let localTone: LocalTone | null = null;
	let nextPlayTime = 0;

	function silence() {
		output?.scheduler.stopAll();
		nextPlayTime = 0;
	}

	function close() {
		const closing = output;
		const tone = localTone;
		output = null;
		localTone = null;
		if (!closing) return;
		if (tone) releaseLocalTone(tone);
		closing.scheduler.stopAll();
		nextPlayTime = 0;
		void closing.ctx.close();
	}

	function outputAt(sampleRate: number): ToneOutput {
		if (output?.sampleRate === sampleRate) return output;
		close();
		output = createOutput(sampleRate);
		return output;
	}

	return {
		async open(sampleRate) {
			const { ctx } = outputAt(sampleRate);
			if (ctx.state === "suspended") await ctx.resume();
		},
		playOscillator(frequencyHz, durationMs) {
			if (!output) return;
			const tone = startLocalTone(output, frequencyHz, durationMs);
			localTone = tone;
			tone.oscillator.onended = () => {
				tone.gain.disconnect();
				if (localTone === tone) localTone = null;
			};
		},
		restartPcm() {
			nextPlayTime = 0;
		},
		schedulePcm(data, format) {
			if (!output) return;
			const samples = readInterleavedPcm(data, format.channels);
			if (!samples) return;
			const startTime = Math.max(
				output.ctx.currentTime + DIRECT_PCM_LEAD_SECONDS,
				nextPlayTime,
			);
			nextPlayTime = output.scheduler.schedule(samples, format, startTime);
		},
		stop() {
			const tone = localTone;
			localTone = null;
			if (tone) fadeOutLocalTone(tone);
			silence();
		},
		close,
	};
}
