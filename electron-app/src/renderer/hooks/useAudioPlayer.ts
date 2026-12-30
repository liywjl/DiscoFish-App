import { useEffect, useState, useSyncExternalStore } from "react";
import type { ClockEstimate } from "../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../shared/timeline-protocol";
import type { AudioOutputMode } from "../lib/audio-output-graph";
import { createPlaybackEngine } from "../lib/playback-engine";
import type { AudioQualityMetrics } from "../lib/playback-health";
import type { AudioSyncMetrics } from "../lib/sync-reporter";

export type { AudioOutputMode } from "../lib/audio-output-graph";
export type { AudioQualityMetrics } from "../lib/playback-health";
export type { AudioSyncMetrics } from "../lib/sync-reporter";

export interface UseAudioPlayerOptions {
	sampleRate?: number;
	channels?: number;
	clockEstimate?: ClockEstimate | null;
	outputMode?: AudioOutputMode;
	onMediaPlay?: () => void;
}

export interface UseAudioPlayerReturn {
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
	getAnalyser: () => AnalyserNode | null;
	ensureAudio: () => void;
	togglePlay: () => void;
	pauseAudio: () => void;
	processAudioData: (ab: ArrayBuffer, timeline?: TimelineAudioMetadata) => void;
	resetAudio: () => void;
	resyncAudio: () => void;
}

export function useAudioPlayer({
	sampleRate = 48000,
	channels = 2,
	clockEstimate = null,
	outputMode = "media-stream",
	onMediaPlay,
}: UseAudioPlayerOptions = {}): UseAudioPlayerReturn {
	const [engine] = useState(() =>
		createPlaybackEngine({
			format: { sampleRate, channels },
			outputMode,
			clockEstimate,
			onMediaPlay,
		}),
	);
	const { isPlaying, quality, sync } = useSyncExternalStore(
		engine.subscribe,
		engine.snapshot,
	);

	useEffect(() => {
		engine.setFormat({ sampleRate, channels });
	}, [engine, sampleRate, channels]);

	useEffect(() => {
		engine.setClock(clockEstimate);
	}, [engine, clockEstimate]);

	useEffect(() => {
		engine.setOutputMode(outputMode);
	}, [engine, outputMode]);

	useEffect(() => () => engine.release(), [engine]);

	return {
		isPlaying,
		quality,
		sync,
		getAnalyser: engine.getAnalyser,
		ensureAudio: engine.ensureOutput,
		togglePlay: engine.togglePlay,
		pauseAudio: engine.pause,
		processAudioData: engine.push,
		resetAudio: engine.reset,
		resyncAudio: engine.resync,
	};
}
