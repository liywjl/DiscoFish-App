import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useListenerConnection } from "./connection/useListenerConnection";
import { useDiagnosticTones } from "./diagnostics/useDiagnosticTones";
import { GuestView } from "./GuestView";
import type { AudioOutputMode } from "./playback/audio-output-graph";
import { useAudioPlayer } from "./playback/useAudioPlayer";

export default function GuestPage() {
	const {
		animatedThemes,
		status,
		statusText,
		channels,
		chosenChannelId,
		currentChannelId,
		subscriptionLoss,
		config,
		clockEstimate,
		joinChannel,
		playDebugTone,
		leave,
		setOnAudioData,
	} = useListenerConnection();
	const [diagnosticOutputMode, setDiagnosticOutputMode] =
		useState<AudioOutputMode>("media-stream");
	// The media Play action goes through the Play button's logic: with no channel
	// selected, playing alone would sit on "Syncing audio" with nothing subscribed.
	// Unlike the button it never pauses, so it does nothing while already playing.
	const latestMediaPlay = useRef<() => void>(() => undefined);

	const {
		isPlaying,
		togglePlay,
		pause,
		ensureOutput,
		push,
		reset,
		resync,
		sync,
		getAnalyser,
	} = useAudioPlayer({
		sampleRate: config.sampleRate,
		channels: config.channels,
		clockEstimate,
		outputMode: diagnosticOutputMode,
		onMediaPlay: () => latestMediaPlay.current(),
	});
	const diagnostics = useDiagnosticTones({
		sampleRate: config.sampleRate,
		channels: config.channels,
		outputMode: diagnosticOutputMode,
		setOutputMode: setDiagnosticOutputMode,
		isPlaying,
		ensureOutput,
		togglePlay,
		reset,
		push,
		setOnAudioData,
		playServerDebugTone: playDebugTone,
		leaveChannel: leave,
	});

	// Connect WebSocket audio data directly to the audio player
	useEffect(() => {
		setOnAudioData(push);

		return () => {
			setOnAudioData(null);
		};
	}, [setOnAudioData, push]);

	// Flush the audio pipeline when a new channel becomes active so the previous
	// channel's tail doesn't leak into it. Do not reset when the channel ends: the
	// player may still have buffered tail audio scheduled.
	useEffect(() => {
		if (currentChannelId) reset();
	}, [currentChannelId, reset]);

	useEffect(() => {
		if (!subscriptionLoss) return;
		pause();
		reset();
	}, [subscriptionLoss, pause, reset]);

	const startPlayback = useCallback(() => {
		if (isPlaying) return;
		ensureOutput();
		togglePlay();
	}, [isPlaying, ensureOutput, togglePlay]);

	const handleSelectChannel = useCallback(
		(channelId: string) => {
			if (channelId !== chosenChannelId) {
				reset();
				joinChannel(channelId);
			}
			startPlayback();
		},
		[chosenChannelId, reset, joinChannel, startPlayback],
	);

	const handleTogglePlay = useCallback(() => {
		if (channels.length === 0) return;
		if (isPlaying) {
			togglePlay();
			return;
		}
		if (!chosenChannelId) {
			handleSelectChannel(channels[0].id);
			return;
		}
		startPlayback();
	}, [
		isPlaying,
		channels,
		chosenChannelId,
		handleSelectChannel,
		startPlayback,
		togglePlay,
	]);

	useEffect(() => {
		latestMediaPlay.current = () => {
			if (!isPlaying) handleTogglePlay();
		};
	});

	const showDiagnostics = useMemo(() => {
		if (import.meta.env.DEV) return true;
		return new URLSearchParams(window.location.search).has("debugAudio");
	}, []);

	return (
		<GuestView
			animatedThemes={animatedThemes}
			status={status}
			statusText={statusText}
			channels={channels}
			currentChannelId={currentChannelId}
			subscriptionLoss={subscriptionLoss}
			isPlaying={isPlaying}
			sync={sync}
			getAnalyser={getAnalyser}
			onSelectChannel={handleSelectChannel}
			onTogglePlay={handleTogglePlay}
			onResync={resync}
			diagnostics={showDiagnostics ? diagnostics : undefined}
		/>
	);
}
