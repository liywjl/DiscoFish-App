import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
	ChannelInfo,
	ControlMessage,
	ServerErrorMessage,
	StreamInfo,
	SubscribedMessage,
} from "../../shared/listener-messages";
import {
	type ClockEstimate,
	type ClockSyncSample,
	selectBestClockEstimate,
} from "../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../shared/timeline-protocol";
import { createListenerStreamTransport } from "../lib/create-listener-stream-transport";
import { listenerDiagnostics } from "../lib/diagnostics";
import type { StreamEvent } from "../lib/listener-stream-protocol";
import type { StreamConnection } from "../lib/listener-stream-transport";
import {
	isSubscriptionLoss,
	type SubscriptionLoss,
} from "../lib/subscription-loss";
import {
	type AudioDataCallback,
	type DebugToneOptions,
	makeWsUrl,
} from "../lib/ws";

export type Status = "connecting" | "connected" | "playing";

// A restarted host can take a moment to restore its channels.
const CHANNEL_RETURN_GRACE_MS = 15_000;
const CLOCK_SAMPLE_LIMIT = 16;
const SUBSCRIBE_ACK_TIMEOUT_MS = 3000;
const RECONNECT_DELAY_MS = 1000;
// The player's target delay plus its late-chunk allowance: anything older can't
// be played. On a link slower than the stream the backlog sits in the host's and
// the network's queues, so only a new connection gets back to live audio.
const MAX_PLAYABLE_AUDIO_AGE_MS = 1750;
const LATE_AUDIO_RECONNECT_MS = 5000;
const LATE_AUDIO_CLOSE_CODE = 4429;

type ControlMessageByType = {
	[Message in ControlMessage as Message["type"]]: Message;
};

type ControlMessageHandlers = {
	[Type in keyof ControlMessageByType]?: (
		message: ControlMessageByType[Type],
	) => void;
};

type StreamEventByType = {
	[Event in StreamEvent as Event["type"]]: Event;
};

type StreamEventHandlers = {
	[Type in keyof StreamEventByType]?: (event: StreamEventByType[Type]) => void;
};

interface ActiveSubscription {
	channelId: string | null;
	streamId: string | null;
	label: string | undefined;
}

export function addClockSample(
	samples: ClockSyncSample[],
	sample: ClockSyncSample,
): ClockSyncSample[] {
	return [...samples, sample].slice(-CLOCK_SAMPLE_LIMIT);
}

function dispatchControlMessage<Type extends keyof ControlMessageByType>(
	handlers: ControlMessageHandlers,
	type: Type,
	message: ControlMessageByType[Type],
) {
	handlers[type]?.(message);
}

function dispatchStreamEvent<Type extends keyof StreamEventByType>(
	handlers: StreamEventHandlers,
	type: Type,
	event: StreamEventByType[Type],
) {
	handlers[type]?.(event);
}

function describeSubscription(
	message: SubscribedMessage,
): ActiveSubscription | null {
	if (message.channelId) {
		return {
			channelId: message.channelId,
			streamId: null,
			label: message.channelName,
		};
	}
	if (message.streamId) {
		return {
			channelId: null,
			streamId: message.streamId,
			label: message.appName,
		};
	}
	return null;
}

export interface UseWebSocketStreamOptions {
	wsUrl?: string;
}

export interface UseWebSocketStreamReturn {
	status: Status;
	statusText: string;
	animatedThemes: boolean;
	streams: StreamInfo[];
	channels: ChannelInfo[];
	currentStreamId: string | null;
	currentChannelId: string | null;
	subscriptionLoss: SubscriptionLoss | null;
	config: { sampleRate: number; channels: number };
	clockEstimate: ClockEstimate | null;
	subscribe: (streamId: string) => void;
	subscribeToChannel: (channelId: string) => void;
	subscribeToDebugTone: (options?: DebugToneOptions) => void;
	unsubscribe: () => void;
	setOnAudioData: (callback: AudioDataCallback | null) => void;
	/** Whether this is what the listener last asked for, answered or not. */
	isSubscribeTarget: (target: {
		channelId?: string;
		streamId?: string;
	}) => boolean;
}

export function useWebSocketStream(
	options: UseWebSocketStreamOptions = {},
): UseWebSocketStreamReturn {
	const wsUrl = options.wsUrl ?? makeWsUrl("/api/stream-ws");

	const [status, setStatus] = useState<Status>("connecting");
	const [statusText, setStatusText] = useState("Connecting…");
	const [animatedThemes, setAnimatedThemes] = useState(false);
	const [streams, setStreams] = useState<StreamInfo[]>([]);
	const [channels, setChannels] = useState<ChannelInfo[]>([]);
	const [currentStreamId, setCurrentStreamId] = useState<string | null>(null);
	const [currentChannelId, setCurrentChannelId] = useState<string | null>(null);
	const [subscriptionLoss, setSubscriptionLoss] =
		useState<SubscriptionLoss | null>(null);
	const [config, setConfig] = useState({ sampleRate: 48000, channels: 2 });
	const [clockEstimate, setClockEstimate] = useState<ClockEstimate | null>(
		null,
	);

	const connectionRef = useRef<StreamConnection | null>(null);
	const onAudioDataRef = useRef<AudioDataCallback | null>(null);
	const currentStreamIdRef = useRef<string | null>(null);
	const clockSamplesRef = useRef<ClockSyncSample[]>([]);
	const clockEstimateRef = useRef<ClockEstimate | null>(null);
	const lateAudioSinceRef = useRef<number | null>(null);
	// True from the moment we send a subscribe/unsubscribe until the server
	// confirms the new subscription. Any binary frames arriving in that window
	// belong to the previous subscription and must be dropped so they don't
	// leak into the new channel as a glitch / looping last note.
	const isSwitchingRef = useRef(false);
	const switchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const opusDisabledRef = useRef(false);
	const lastSubscribeTargetRef = useRef<
		{ streamId: string } | { channelId: string } | null
	>(null);
	const isResumingRef = useRef(false);
	const channelReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);

	const clearSwitchTimeout = useCallback(() => {
		if (switchTimeoutRef.current) clearTimeout(switchTimeoutRef.current);
		switchTimeoutRef.current = null;
	}, []);

	const finishSwitching = useCallback(() => {
		isSwitchingRef.current = false;
		clearSwitchTimeout();
	}, [clearSwitchTimeout]);

	const beginSwitching = useCallback(() => {
		isSwitchingRef.current = true;
		clearSwitchTimeout();
		switchTimeoutRef.current = setTimeout(
			finishSwitching,
			SUBSCRIBE_ACK_TIMEOUT_MS,
		);
	}, [clearSwitchTimeout, finishSwitching]);

	const handleOpusFailure = useCallback(
		(reason: string) => {
			console.warn(
				"[useWebSocketStream] Opus decoding unavailable — falling back to PCM:",
				reason,
			);
			listenerDiagnostics.record("codec.fallback");
			opusDisabledRef.current = true;
			// Automatically re-subscribe without offering opus so the server
			// switches this client back to pcm v1 packets.
			const connection = connectionRef.current;
			const target = lastSubscribeTargetRef.current;
			if (connection?.isOpen && target) {
				beginSwitching();
				connection.send(JSON.stringify({ type: "subscribe", ...target }));
			}
		},
		[beginSwitching],
	);

	const buildSubscribeMessage = useCallback(
		(target: { streamId: string } | { channelId: string }) => {
			lastSubscribeTargetRef.current = target;
			return JSON.stringify({
				type: "subscribe",
				...target,
				...(opusDisabledRef.current ? {} : { codecs: ["opus", "pcm"] }),
			});
		},
		[],
	);

	// Keep refs in sync
	useEffect(() => {
		currentStreamIdRef.current = currentStreamId;
	}, [currentStreamId]);

	const showSubscription = useCallback((message: SubscribedMessage) => {
		const subscription = describeSubscription(message);
		if (!subscription) return;
		setCurrentChannelId(subscription.channelId);
		setCurrentStreamId(subscription.streamId);
		setStatus("playing");
		setStatusText(`Playing: ${subscription.label}`);
	}, []);

	const clearSubscription = useCallback(() => {
		lastSubscribeTargetRef.current = null;
		connectionRef.current?.stopDecoding();
		setCurrentStreamId(null);
		setCurrentChannelId(null);
		setStatus("connected");
		setStatusText("Connected");
		finishSwitching();
	}, [finishSwitching]);

	const stopWaitingForChannel = useCallback(() => {
		if (channelReturnTimerRef.current)
			clearTimeout(channelReturnTimerRef.current);
		channelReturnTimerRef.current = null;
	}, []);

	const waitForChannelToReturn = useCallback(() => {
		finishSwitching();
		setStatus("connecting");
		setStatusText("Waiting for the channel to come back...");
		channelReturnTimerRef.current = setTimeout(() => {
			channelReturnTimerRef.current = null;
			clearSubscription();
			setSubscriptionLoss("subscription_unavailable");
		}, CHANNEL_RETURN_GRACE_MS);
	}, [clearSubscription, finishSwitching]);

	const isSubscribeTarget = useCallback(
		({ channelId, streamId }: { channelId?: string; streamId?: string }) => {
			const target = lastSubscribeTargetRef.current;
			if (!target) return false;
			if ("channelId" in target) return target.channelId === channelId;
			return target.streamId === streamId;
		},
		[],
	);

	const handleServerError = useCallback(
		({ code, channelId, streamId }: ServerErrorMessage) => {
			if (!isSubscriptionLoss(code)) {
				finishSwitching();
				return;
			}
			const namesTarget = channelId !== undefined || streamId !== undefined;
			const isForEarlierChoice =
				namesTarget && !isSubscribeTarget({ channelId, streamId });
			if (isForEarlierChoice) return;

			const isResumeRefused =
				code === "subscription_unavailable" && isResumingRef.current;
			isResumingRef.current = false;
			if (isResumeRefused) {
				waitForChannelToReturn();
				return;
			}
			stopWaitingForChannel();
			clearSubscription();
			setSubscriptionLoss(code);
		},
		[
			clearSubscription,
			finishSwitching,
			isSubscribeTarget,
			stopWaitingForChannel,
			waitForChannelToReturn,
		],
	);

	const resubscribeIfChannelReturned = useCallback(
		(channels: ChannelInfo[]) => {
			const target = lastSubscribeTargetRef.current;
			const isWaiting = channelReturnTimerRef.current !== null;
			if (!isWaiting || !target || !("channelId" in target)) return;
			if (!channels.some((channel) => channel.id === target.channelId)) return;
			stopWaitingForChannel();
			isResumingRef.current = true;
			beginSwitching();
			connectionRef.current?.send(buildSubscribeMessage(target));
		},
		[beginSwitching, buildSubscribeMessage, stopWaitingForChannel],
	);

	const controlMessageHandlers = useMemo<ControlMessageHandlers>(
		() => ({
			listener_settings: (message) =>
				setAnimatedThemes(message.animatedThemes === true),
			streams: (message) => {
				setStreams(message.streams || []);
				setChannels(message.channels || []);
				if (message.config) setConfig(message.config);
				resubscribeIfChannelReturned(message.channels || []);
			},
			subscribed: (message) => {
				const isForEarlierChoice =
					lastSubscribeTargetRef.current !== null &&
					!isSubscribeTarget(message);
				if (isForEarlierChoice) return;
				isResumingRef.current = false;
				listenerDiagnostics.record("transport.subscribed", {
					opus: message.codec === "opus",
				});
				showSubscription(message);
				finishSwitching();
			},
			stream_ended: (message) => {
				if (message.streamId !== currentStreamIdRef.current) return;
				lastSubscribeTargetRef.current = null;
				setCurrentStreamId(null);
				setStatus("connected");
				setStatusText("Stream ended — select another");
			},
			server_error: handleServerError,
		}),
		[
			finishSwitching,
			handleServerError,
			isSubscribeTarget,
			resubscribeIfChannelReturned,
			showSubscription,
		],
	);

	const handleOpen = useCallback(() => {
		listenerDiagnostics.record("transport.connected");
		const target = lastSubscribeTargetRef.current;
		if (!target) {
			setStatus("connected");
			setStatusText("Connected");
		}
		if (target) {
			isResumingRef.current = true;
			beginSwitching();
			connectionRef.current?.send(buildSubscribeMessage(target));
		}
	}, [beginSwitching, buildSubscribeMessage]);

	const streamEventHandlers = useMemo<StreamEventHandlers>(
		() => ({
			open: handleOpen,
			control: ({ message }) =>
				dispatchControlMessage(controlMessageHandlers, message.type, message),
			clock_sample: ({ sample }) => {
				clockSamplesRef.current = addClockSample(
					clockSamplesRef.current,
					sample,
				);
				clockEstimateRef.current = selectBestClockEstimate(
					clockSamplesRef.current,
				);
				setClockEstimate(clockEstimateRef.current);
			},
			audio: ({ audio, metadata }) => {
				const onAudioData = onAudioDataRef.current;
				if (isSwitchingRef.current || !onAudioData) return;
				onAudioData(audio, metadata);
			},
			codec_failed: ({ reason }) => handleOpusFailure(reason),
			error: () => listenerDiagnostics.record("transport.error"),
		}),
		[controlMessageHandlers, handleOpen, handleOpusFailure],
	);

	useEffect(() => {
		const transport = createListenerStreamTransport();
		let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
		let shouldReconnect = true;

		function handleClosed({ code }: { code: number }) {
			listenerDiagnostics.record("transport.closed", { code });
			if (!shouldReconnect) return;
			stopWaitingForChannel();
			clockSamplesRef.current = [];
			clockEstimateRef.current = null;
			lateAudioSinceRef.current = null;
			setClockEstimate(null);
			beginSwitching();
			setStatus("connecting");
			setStatusText("Disconnected — reconnecting...");
			reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
		}

		function hasBeenTooLateForLong(metadata?: TimelineAudioMetadata) {
			const estimate = clockEstimateRef.current;
			if (!metadata || !estimate) return false;
			const nowMs = performance.now();
			const ageMs = nowMs + estimate.serverOffsetMs - metadata.serverTimeMs;
			if (ageMs <= MAX_PLAYABLE_AUDIO_AGE_MS) {
				lateAudioSinceRef.current = null;
				return false;
			}
			lateAudioSinceRef.current ??= nowMs;
			return nowMs - lateAudioSinceRef.current >= LATE_AUDIO_RECONNECT_MS;
		}

		const handlers: StreamEventHandlers = {
			...streamEventHandlers,
			audio: (event) => {
				if (hasBeenTooLateForLong(event.metadata)) {
					connectionRef.current?.close();
					handleClosed({ code: LATE_AUDIO_CLOSE_CODE });
					return;
				}
				streamEventHandlers.audio?.(event);
			},
			closed: handleClosed,
		};

		function connect() {
			if (!shouldReconnect) return;
			setStatus("connecting");
			setStatusText("Connecting…");

			// A worker crash during the reconnect wait has already opened a socket
			// on the fallback transport, and two would deliver every packet twice.
			connectionRef.current?.close();
			listenerDiagnostics.record("transport.connecting");
			connectionRef.current = transport.connect(wsUrl, (event) =>
				dispatchStreamEvent(handlers, event.type, event),
			);
		}

		connect();
		return () => {
			shouldReconnect = false;
			if (reconnectTimer) clearTimeout(reconnectTimer);
			connectionRef.current?.close();
			connectionRef.current = null;
			transport.dispose();
			clearSwitchTimeout();
			stopWaitingForChannel();
		};
	}, [
		wsUrl,
		streamEventHandlers,
		beginSwitching,
		clearSwitchTimeout,
		stopWaitingForChannel,
	]);

	const switchSubscription = useCallback(
		(createSubscribeMessage: () => string) => {
			setSubscriptionLoss(null);
			const connection = connectionRef.current;
			if (!connection?.isOpen) {
				// Building the message remembers the target; opening subscribes to it.
				createSubscribeMessage();
				return;
			}

			stopWaitingForChannel();
			isResumingRef.current = false;
			beginSwitching();
			const hasSubscription =
				currentStreamId !== null || currentChannelId !== null;
			if (hasSubscription) {
				connection.send(JSON.stringify({ type: "unsubscribe" }));
			}
			connection.send(createSubscribeMessage());
		},
		[beginSwitching, currentStreamId, currentChannelId, stopWaitingForChannel],
	);

	const subscribe = useCallback(
		(streamId: string) => {
			switchSubscription(() => buildSubscribeMessage({ streamId }));
		},
		[switchSubscription, buildSubscribeMessage],
	);

	const subscribeToChannel = useCallback(
		(channelId: string) => {
			switchSubscription(() => buildSubscribeMessage({ channelId }));
		},
		[switchSubscription, buildSubscribeMessage],
	);

	const subscribeToDebugTone = useCallback(
		(options: DebugToneOptions = {}) => {
			switchSubscription(() => {
				// Debug tones always stream as pcm.
				lastSubscribeTargetRef.current = null;
				connectionRef.current?.stopDecoding();
				return JSON.stringify({
					type: "subscribe_debug_tone",
					frequencyHz: options.frequencyHz ?? 440,
					gain: options.gain ?? 0.12,
					durationMs: options.durationMs ?? 3000,
				});
			});
		},
		[switchSubscription],
	);

	const unsubscribe = useCallback(() => {
		const connection = connectionRef.current;
		if (!connection?.isOpen) return;
		connection.send(JSON.stringify({ type: "unsubscribe" }));
		clearSubscription();
	}, [clearSubscription]);

	// Callback for audio data handler registration
	const setOnAudioData = useCallback((callback: AudioDataCallback | null) => {
		onAudioDataRef.current = callback;
	}, []);

	return {
		status,
		statusText,
		animatedThemes,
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
	};
}
