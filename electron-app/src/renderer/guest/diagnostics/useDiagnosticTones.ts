import { useCallback, useEffect, useRef, useState } from "react";
import type {
	AudioDataCallback,
	DebugToneOptions,
} from "../connection/listener-connection";
import type { AudioOutputMode } from "../playback/audio-output-graph";
import { createTonePlayer, DIAGNOSTIC_TONE_GAIN } from "./tone-player";

const DEFAULT_DURATION_MS = 3000;
const COUNTDOWN_INTERVAL_MS = 100;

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
	ensureOutput: () => void;
	togglePlay: () => void;
	reset: () => void;
	push: AudioDataCallback;
	setOnAudioData: (callback: AudioDataCallback | null) => void;
	playServerDebugTone: (options?: DebugToneOptions) => void;
	leaveChannel: () => void;
}

export function useDiagnosticTones({
	sampleRate,
	channels,
	outputMode,
	setOutputMode,
	isPlaying,
	ensureOutput,
	togglePlay,
	reset,
	push,
	setOnAudioData,
	playServerDebugTone,
	leaveChannel,
}: UseDiagnosticTonesOptions): DiagnosticTonesControls {
	const [durationMs, setDurationMs] = useState(DEFAULT_DURATION_MS);
	const [activeToneLabel, setActiveToneLabel] = useState<string | null>(null);
	const [remainingMs, setRemainingMs] = useState(0);
	const [player] = useState(createTonePlayer);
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
		setOnAudioData(push);
	}, [push, setOnAudioData]);

	const clearToneStatus = useCallback(() => {
		if (countdownRef.current) {
			clearInterval(countdownRef.current);
			countdownRef.current = null;
		}
		setActiveToneLabel(null);
		setRemainingMs(0);
	}, []);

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
		player.stop();
		leaveChannel();
		routeAudioToPlayer();
		reset();
		clearToneStatus();
	}, [
		beginToneGeneration,
		clearToneStatus,
		player,
		reset,
		routeAudioToPlayer,
		leaveChannel,
	]);

	useEffect(() => {
		return () => {
			beginToneGeneration();
			clearToneStatus();
			player.close();
		};
	}, [beginToneGeneration, clearToneStatus, player]);

	const playLocalTone = useCallback(
		(frequencyHz: number, toneDurationMs: number) => {
			stopTone();
			const toneId = toneGenerationRef.current;
			void (async () => {
				await player.open(sampleRate);
				if (!isCurrentTone(toneId)) return;
				player.playOscillator(frequencyHz, toneDurationMs);
				startCountdown(`Browser ${frequencyHz}Hz`, toneDurationMs, toneId);
			})();
		},
		[isCurrentTone, player, sampleRate, startCountdown, stopTone],
	);

	const playDirectServerTone = useCallback(
		async (frequencyHz: number, toneDurationMs: number, toneId: number) => {
			await player.open(sampleRate);
			if (!isCurrentTone(toneId)) return;
			player.restartPcm();
			setOnAudioData((data) =>
				player.schedulePcm(data, { channels, sampleRate }),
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
			isCurrentTone,
			player,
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
			ensureOutput();
			reset();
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
			ensureOutput,
			isPlaying,
			outputMode,
			playDirectServerTone,
			reset,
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
