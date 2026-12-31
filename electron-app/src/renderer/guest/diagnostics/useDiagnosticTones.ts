import { useCallback, useEffect, useRef, useState } from "react";
import type {
	AudioDataCallback,
	DebugToneOptions,
} from "../../server-api/server-messages";
import {
	type PcmFormat,
	readInterleavedPcm,
	scheduleInterleavedPcm,
} from "../playback/pcm-playback";
import type { AudioOutputMode } from "../playback/useAudioPlayer";

const DIAGNOSTIC_TONE_GAIN = 0.12;
const DEFAULT_DURATION_MS = 3000;
const COUNTDOWN_INTERVAL_MS = 100;
const DIRECT_PCM_LEAD_SECONDS = 0.05;
const LOCAL_TONE_MAX_FADE_SECONDS = 0.035;
const LOCAL_TONE_STOP_FADE_SECONDS = 0.03;
const SILENT_GAIN = 0.0001;

interface DiagnosticOutput {
	sampleRate: number;
	ctx: AudioContext;
	gain: GainNode;
	sources: Set<AudioScheduledSourceNode>;
	nextPlayTime: number;
}

interface LocalTone {
	oscillator: OscillatorNode;
	gain: GainNode;
}

export interface DiagnosticTonesControls {
	durationMs: number;
	outputMode: AudioOutputMode;
	activeToneLabel: string | null;
	remainingMs: number;
	setDurationMs: (durationMs: number) => void;
	setOutputMode: (mode: AudioOutputMode) => void;
	playLocalTone: (frequencyHz: number, durationMs: number) => void;
	playServerTone: (frequencyHz: number, durationMs: number) => void;
	stopTone: () => void;
}

export interface UseDiagnosticTonesOptions {
	sampleRate: number;
	channels: number;
	outputMode: AudioOutputMode;
	setOutputMode: (mode: AudioOutputMode) => void;
	isPlaying: boolean;
	ensureAudio: () => void;
	togglePlay: () => void;
	resetAudio: () => void;
	processAudioData: AudioDataCallback;
	setOnAudioData: (callback: AudioDataCallback | null) => void;
	playServerDebugTone: (options?: DebugToneOptions) => void;
	leaveChannel: () => void;
}

function createDiagnosticOutput(sampleRate: number): DiagnosticOutput {
	const AudioContextCtor =
		window.AudioContext ||
		(window as unknown as { webkitAudioContext: typeof AudioContext })
			.webkitAudioContext;
	const ctx = new AudioContextCtor({ sampleRate });
	const gain = ctx.createGain();
	gain.gain.value = 1;
	gain.connect(ctx.destination);
	return { sampleRate, ctx, gain, sources: new Set(), nextPlayTime: 0 };
}

function isInvalidStateError(error: unknown) {
	return error instanceof DOMException && error.name === "InvalidStateError";
}

function stopSource(source: AudioScheduledSourceNode) {
	source.onended = null;
	try {
		source.stop();
	} catch (error) {
		if (!isInvalidStateError(error)) throw error;
	}
	source.disconnect();
}

function silenceOutput(output: DiagnosticOutput) {
	for (const source of output.sources) stopSource(source);
	output.sources.clear();
	output.nextPlayTime = 0;
}

function releaseLocalTone({ oscillator, gain }: LocalTone) {
	stopSource(oscillator);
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
	output: DiagnosticOutput,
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

function scheduleDirectPcm(
	output: DiagnosticOutput,
	data: ArrayBuffer,
	format: PcmFormat,
) {
	const samples = readInterleavedPcm(data, format.channels);
	if (!samples) return;
	output.nextPlayTime = scheduleInterleavedPcm({
		ctx: output.ctx,
		samples,
		format,
		destination: output.gain,
		sources: output.sources,
		startTime: Math.max(
			output.ctx.currentTime + DIRECT_PCM_LEAD_SECONDS,
			output.nextPlayTime,
		),
	});
}

export function useDiagnosticTones({
	sampleRate,
	channels,
	outputMode,
	setOutputMode,
	isPlaying,
	ensureAudio,
	togglePlay,
	resetAudio,
	processAudioData,
	setOnAudioData,
	playServerDebugTone,
	leaveChannel,
}: UseDiagnosticTonesOptions): DiagnosticTonesControls {
	const [durationMs, setDurationMs] = useState(DEFAULT_DURATION_MS);
	const [activeToneLabel, setActiveToneLabel] = useState<string | null>(null);
	const [remainingMs, setRemainingMs] = useState(0);
	const outputRef = useRef<DiagnosticOutput | null>(null);
	const localToneRef = useRef<LocalTone | null>(null);
	const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const toneGenerationRef = useRef(0);

	const beginToneGeneration = useCallback(() => {
		toneGenerationRef.current += 1;
		return toneGenerationRef.current;
	}, []);

	const isCurrentTone = useCallback(
		(toneId: number) => toneGenerationRef.current === toneId,
		[],
	);

	const routeAudioToPlayer = useCallback(() => {
		setOnAudioData(processAudioData);
	}, [processAudioData, setOnAudioData]);

	const clearToneStatus = useCallback(() => {
		if (countdownRef.current) {
			clearInterval(countdownRef.current);
			countdownRef.current = null;
		}
		setActiveToneLabel(null);
		setRemainingMs(0);
	}, []);

	const stopLocalTone = useCallback(() => {
		const tone = localToneRef.current;
		if (!tone) return;
		localToneRef.current = null;
		outputRef.current?.sources.delete(tone.oscillator);
		fadeOutLocalTone(tone);
	}, []);

	const closeOutput = useCallback(() => {
		const output = outputRef.current;
		const tone = localToneRef.current;
		outputRef.current = null;
		localToneRef.current = null;
		if (!output) return;
		if (tone) {
			output.sources.delete(tone.oscillator);
			releaseLocalTone(tone);
		}
		silenceOutput(output);
		void output.ctx.close();
	}, []);

	const openOutput = useCallback(() => {
		closeOutput();
		const output = createDiagnosticOutput(sampleRate);
		outputRef.current = output;
		return output;
	}, [closeOutput, sampleRate]);

	const getOutput = useCallback(async () => {
		const existing = outputRef.current;
		const output =
			existing?.sampleRate === sampleRate ? existing : openOutput();
		if (output.ctx.state === "suspended") {
			await output.ctx.resume();
		}
		return output;
	}, [openOutput, sampleRate]);

	const finishTone = useCallback(
		(toneId: number) => {
			if (!isCurrentTone(toneId)) return;
			beginToneGeneration();
			routeAudioToPlayer();
			clearToneStatus();
		},
		[beginToneGeneration, clearToneStatus, isCurrentTone, routeAudioToPlayer],
	);

	const startCountdown = useCallback(
		(label: string, toneDurationMs: number, toneId: number) => {
			clearToneStatus();
			const startedAt = performance.now();
			setActiveToneLabel(label);
			setRemainingMs(toneDurationMs);
			countdownRef.current = setInterval(() => {
				const elapsed = performance.now() - startedAt;
				const remaining = Math.max(0, toneDurationMs - elapsed);
				setRemainingMs(remaining);
				if (remaining <= 0) finishTone(toneId);
			}, COUNTDOWN_INTERVAL_MS);
		},
		[clearToneStatus, finishTone],
	);

	const stopTone = useCallback(() => {
		beginToneGeneration();
		stopLocalTone();
		if (outputRef.current) silenceOutput(outputRef.current);
		leaveChannel();
		routeAudioToPlayer();
		resetAudio();
		clearToneStatus();
	}, [
		beginToneGeneration,
		clearToneStatus,
		resetAudio,
		routeAudioToPlayer,
		stopLocalTone,
		leaveChannel,
	]);

	useEffect(() => {
		return () => {
			beginToneGeneration();
			clearToneStatus();
			closeOutput();
		};
	}, [beginToneGeneration, clearToneStatus, closeOutput]);

	const playLocalTone = useCallback(
		(frequencyHz: number, toneDurationMs: number) => {
			stopTone();
			const toneId = toneGenerationRef.current;
			void (async () => {
				const output = await getOutput();
				if (!isCurrentTone(toneId)) return;
				const tone = startLocalTone(output, frequencyHz, toneDurationMs);
				localToneRef.current = tone;
				output.sources.add(tone.oscillator);
				tone.oscillator.onended = () => {
					tone.gain.disconnect();
					output.sources.delete(tone.oscillator);
					if (localToneRef.current === tone) localToneRef.current = null;
				};
				startCountdown(`Browser ${frequencyHz}Hz`, toneDurationMs, toneId);
			})();
		},
		[getOutput, isCurrentTone, startCountdown, stopTone],
	);

	const playDirectServerTone = useCallback(
		async (frequencyHz: number, toneDurationMs: number, toneId: number) => {
			const output = await getOutput();
			if (!isCurrentTone(toneId)) return;
			output.nextPlayTime = 0;
			setOnAudioData((data) =>
				scheduleDirectPcm(output, data, { channels, sampleRate }),
			);
			playServerDebugTone({
				frequencyHz,
				gain: DIAGNOSTIC_TONE_GAIN,
				durationMs: toneDurationMs,
			});
			startCountdown(
				`Server ${frequencyHz}Hz (direct decode)`,
				toneDurationMs,
				toneId,
			);
		},
		[
			channels,
			getOutput,
			isCurrentTone,
			sampleRate,
			setOnAudioData,
			startCountdown,
			playServerDebugTone,
		],
	);

	const playServerTone = useCallback(
		(frequencyHz: number, toneDurationMs: number) => {
			stopTone();
			const toneId = toneGenerationRef.current;
			if (outputMode === "direct") {
				void playDirectServerTone(frequencyHz, toneDurationMs, toneId);
				return;
			}
			ensureAudio();
			resetAudio();
			playServerDebugTone({
				frequencyHz,
				gain: DIAGNOSTIC_TONE_GAIN,
				durationMs: toneDurationMs,
			});
			startCountdown(
				`Server ${frequencyHz}Hz (background)`,
				toneDurationMs,
				toneId,
			);
			if (!isPlaying) togglePlay();
		},
		[
			ensureAudio,
			isPlaying,
			outputMode,
			playDirectServerTone,
			resetAudio,
			startCountdown,
			stopTone,
			playServerDebugTone,
			togglePlay,
		],
	);

	return {
		durationMs,
		outputMode,
		activeToneLabel,
		remainingMs,
		setDurationMs,
		setOutputMode,
		playLocalTone,
		playServerTone,
		stopTone,
	};
}
