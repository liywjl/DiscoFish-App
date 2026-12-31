import { useEffect, useState, useSyncExternalStore } from "react";
import type { ClockEstimate } from "../../../shared/timeline-clock";
import type { AudioOutputMode } from "./audio-output-graph";
import {
	createPlaybackEngine,
	type PlaybackEngine,
	type PlaybackSnapshot,
} from "./playback-engine";

export interface UseAudioPlayerOptions {
	sampleRate?: number;
	channels?: number;
	clockEstimate?: ClockEstimate | null;
	outputMode?: AudioOutputMode;
	onMediaPlay?: () => void;
}

export type UseAudioPlayerReturn = PlaybackSnapshot &
	Pick<
		PlaybackEngine,
		| "getAnalyser"
		| "ensureOutput"
		| "togglePlay"
		| "pause"
		| "push"
		| "reset"
		| "resync"
	>;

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
	const { isPlaying, sync } = useSyncExternalStore(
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
		sync,
		getAnalyser: engine.getAnalyser,
		ensureOutput: engine.ensureOutput,
		togglePlay: engine.togglePlay,
		pause: engine.pause,
		push: engine.push,
		reset: engine.reset,
		resync: engine.resync,
	};
}
