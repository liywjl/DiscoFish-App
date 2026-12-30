import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListenView } from "../components/ListenView";
import { type AudioOutputMode, useAudioPlayer } from "../hooks/useAudioPlayer";
import { useDiagnosticTones } from "../hooks/useDiagnosticTones";
import { useWebSocketStream } from "../hooks/useWebSocketStream";
import {
	getAudioSubscriptionKey,
	shouldResetAudioForSubscriptionTransition,
} from "../lib/audio-subscription";
import { makeWsUrl } from "../lib/ws";

export default function Listen() {
	const wsUrl = useMemo(() => makeWsUrl("/api/stream-ws"), []);

	const {
		animatedThemes,
		status,
		statusText,
		streams,
		channels,
		currentStreamId,
		currentChannelId,
		subscriptionLoss,
		config,
		clockEstimate,
		subscribe,
		subscribeToChannel,
		subscribeToDebugTone,
		unsubscribe,
		setOnAudioData,
		isSubscribeTarget,
	} = useWebSocketStream({ wsUrl });
	const [diagnosticOutputMode, setDiagnosticOutputMode] =
		useState<AudioOutputMode>("media-stream");
	// The media Play action goes through the Play button's logic: with no channel
	// selected, playing alone would sit on "Syncing audio" with nothing subscribed.
	// Unlike the button it never pauses, so it does nothing while already playing.
	const latestMediaPlay = useRef<() => void>(() => undefined);

	const {
		isPlaying,
		togglePlay,
		pauseAudio,
		ensureAudio,
		processAudioData,
		resetAudio,
		resyncAudio,
		quality,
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
		ensureAudio,
		togglePlay,
		resetAudio,
		processAudioData,
		setOnAudioData,
		subscribeToDebugTone,
		unsubscribe,
	});
	const previousAudioSubscriptionKeyRef = useRef<string | null>(null);

	// Connect WebSocket audio data directly to the audio player
	useEffect(() => {
		setOnAudioData(processAudioData);

		return () => {
			setOnAudioData(null);
		};
	}, [setOnAudioData, processAudioData]);

	const activeAudioSubscriptionKey = useMemo(
		() => getAudioSubscriptionKey(currentChannelId, currentStreamId),
		[currentChannelId, currentStreamId],
	);

	// Flush audio pipeline when a new subscription becomes active so the previous
	// channel's tail doesn't leak into the new channel. Do not reset on
	// stream_ended/null transitions: the player may still have buffered tail audio
	// scheduled, especially for diagnostic tones.
	useEffect(() => {
		if (
			shouldResetAudioForSubscriptionTransition(
				previousAudioSubscriptionKeyRef.current,
				activeAudioSubscriptionKey,
			)
		) {
			resetAudio();
		}
		previousAudioSubscriptionKeyRef.current = activeAudioSubscriptionKey;
	}, [activeAudioSubscriptionKey, resetAudio]);

	useEffect(() => {
		if (!subscriptionLoss) return;
		pauseAudio();
		resetAudio();
	}, [subscriptionLoss, pauseAudio, resetAudio]);

	const startPlayback = useCallback(() => {
		if (isPlaying) return;
		ensureAudio();
		togglePlay();
	}, [isPlaying, ensureAudio, togglePlay]);

	const handleSelectChannel = useCallback(
		(channelId: string) => {
			if (!isSubscribeTarget({ channelId })) {
				resetAudio();
				subscribeToChannel(channelId);
			}
			startPlayback();
		},
		[isSubscribeTarget, resetAudio, subscribeToChannel, startPlayback],
	);

	const handleSelectStream = useCallback(
		(streamId: string) => {
			if (!isSubscribeTarget({ streamId })) {
				resetAudio();
				subscribe(streamId);
			}
			startPlayback();
		},
		[isSubscribeTarget, resetAudio, subscribe, startPlayback],
	);

	const handleTogglePlay = useCallback(() => {
		if (channels.length === 0 && streams.length === 0) return;
		if (isPlaying) {
			togglePlay();
			return;
		}
		if (!currentChannelId && !currentStreamId) {
			if (channels.length > 0) handleSelectChannel(channels[0].id);
			else handleSelectStream(streams[0].id);
			return;
		}
		startPlayback();
	}, [
		isPlaying,
		channels,
		streams,
		currentChannelId,
		currentStreamId,
		handleSelectChannel,
		handleSelectStream,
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
		<ListenView
			animatedThemes={animatedThemes}
			status={status}
			statusText={statusText}
			streams={streams}
			channels={channels}
			currentStreamId={currentStreamId}
			currentChannelId={currentChannelId}
			subscriptionLoss={subscriptionLoss}
			isPlaying={isPlaying}
			quality={quality}
			sync={sync}
			getAnalyser={getAnalyser}
			onSelectStream={handleSelectStream}
			onSelectChannel={handleSelectChannel}
			onTogglePlay={handleTogglePlay}
			onResync={resyncAudio}
			diagnostics={showDiagnostics ? diagnostics : undefined}
		/>
	);
}
