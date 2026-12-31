import type {
	ChannelInfo,
	ControlMessage,
	ServerErrorMessage,
} from "../../../shared/listener-messages";
import {
	type ClockEstimate,
	type ClockSyncSample,
	selectBestClockEstimate,
} from "../../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";
import { listenerDiagnostics } from "../../support-report/diagnostics";
import { createListenerStreamTransport } from "./create-listener-stream-transport";
import { createLateAudioWatch } from "./late-audio-watch";
import type { StreamEvent } from "./listener-stream-protocol";
import type {
	StreamConnection,
	StreamTransport,
} from "./listener-stream-transport";
import { isSubscriptionLoss, type SubscriptionLoss } from "./subscription-loss";

// A restarted host can take a moment to restore its channels.
const CHANNEL_RETURN_GRACE_MS = 15_000;
const CLOCK_SAMPLE_LIMIT = 8;
const RECONNECT_DELAY_MS = 1000;
const LATE_AUDIO_CLOSE_CODE = 4429;

type Stage =
	| "offline"
	| "connecting"
	| "idle"
	| "joining"
	| "resuming"
	| "awaiting-return"
	| "listening";

export type ConnectionStatus = "connecting" | "connected" | "playing";

export type DebugToneOptions = {
	frequencyHz?: number;
	gain?: number;
	durationMs?: number;
};

export type AudioDataCallback = (
	ab: ArrayBuffer,
	timeline: TimelineAudioMetadata,
) => void;

type Choice = { channelId: string } | "tone";

interface ListenerSnapshot {
	status: ConnectionStatus;
	statusText: string;
	animatedThemes: boolean;
	channels: ChannelInfo[];
	choice: Choice | null;
	currentChannelId: string | null;
	subscriptionLoss: SubscriptionLoss | null;
	config: { sampleRate: number; channels: number };
	clockEstimate: ClockEstimate | null;
}

export interface ListenerConnection {
	snapshot(): ListenerSnapshot;
	subscribe(listener: () => void): () => void;
	open(): void;
	close(): void;
	joinChannel(channelId: string): void;
	playDebugTone(options?: DebugToneOptions): void;
	leave(): void;
	setOnAudioData(callback: AudioDataCallback | null): void;
}

const CONNECTING_TEXT: Partial<Record<Stage, string>> = {
	offline: "Disconnected — reconnecting...",
	connecting: "Connecting…",
	resuming: "Connecting…",
	"awaiting-return": "Waiting for the channel to come back...",
};

const INITIAL_SNAPSHOT: ListenerSnapshot = {
	status: "connecting",
	statusText: "Connecting…",
	animatedThemes: false,
	channels: [],
	choice: null,
	currentChannelId: null,
	subscriptionLoss: null,
	config: { sampleRate: 48000, channels: 2 },
	clockEstimate: null,
};

export function chosenChannelId(choice: Choice | null): string | null {
	if (choice === null || choice === "tone") return null;
	return choice.channelId;
}

function describeStage(
	stage: Stage,
	playingLabel: string | null,
): Pick<ListenerSnapshot, "status" | "statusText"> {
	const connectingText = CONNECTING_TEXT[stage];
	if (connectingText)
		return { status: "connecting", statusText: connectingText };
	if (playingLabel)
		return { status: "playing", statusText: `Playing: ${playingLabel}` };
	return { status: "connected", statusText: "Connected" };
}

export function createListenerConnection(
	url: string,
	createTransport: () => StreamTransport = createListenerStreamTransport,
): ListenerConnection {
	const listeners = new Set<() => void>();
	const lateAudio = createLateAudioWatch();
	let snapshot = INITIAL_SNAPSHOT;
	let stage: Stage = "connecting";
	let playingLabel: string | null = null;
	let isOpusUnavailable = false;
	let clockSamples: ClockSyncSample[] = [];
	let transport: StreamTransport | null = null;
	let socket: StreamConnection | null = null;
	let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	let channelReturnTimer: ReturnType<typeof setTimeout> | undefined;
	let onAudioData: AudioDataCallback | null = null;

	function publish(change: Partial<ListenerSnapshot>) {
		snapshot = { ...snapshot, ...change };
		for (const listener of listeners) listener();
	}

	function enter(next: Stage, change: Partial<ListenerSnapshot> = {}) {
		clearTimeout(channelReturnTimer);
		stage = next;
		publish({ ...change, ...describeStage(stage, playingLabel) });
	}

	function isOnline() {
		return stage !== "offline" && stage !== "connecting";
	}

	function send(message: Record<string, unknown>) {
		socket?.send(JSON.stringify(message));
	}

	function requestChannel(channelId: string, next: "joining" | "resuming") {
		send({
			type: "subscribe",
			channelId,
			codecs: isOpusUnavailable ? ["pcm"] : ["opus", "pcm"],
		});
		enter(next);
	}

	function becomeIdle(subscriptionLoss: SubscriptionLoss | null = null) {
		playingLabel = null;
		socket?.stopDecoding();
		enter("idle", {
			choice: null,
			currentChannelId: null,
			subscriptionLoss,
		});
	}

	function connect() {
		enter("connecting");
		// A worker crash during the reconnect wait has already opened a socket
		// on the fallback transport, and two would deliver every packet twice.
		socket?.close();
		listenerDiagnostics.record("transport.connecting");
		socket = transport?.connect(url, handleEvent) ?? null;
	}

	function handleOpened() {
		listenerDiagnostics.record("transport.connected");
		const channelId = chosenChannelId(snapshot.choice);
		if (channelId) requestChannel(channelId, "resuming");
		else enter("idle");
	}

	function handleClosed(code: number) {
		listenerDiagnostics.record("transport.closed", { code });
		playingLabel = null;
		clockSamples = [];
		lateAudio.reset();
		const choice = snapshot.choice === "tone" ? null : snapshot.choice;
		enter("offline", { choice, clockEstimate: null });
		reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
	}

	function handleAudio(audio: ArrayBuffer, metadata: TimelineAudioMetadata) {
		const hasFallenBehind = lateAudio.hasFallenBehind(
			metadata,
			snapshot.clockEstimate,
			performance.now(),
		);
		if (hasFallenBehind) {
			socket?.close();
			handleClosed(LATE_AUDIO_CLOSE_CODE);
			return;
		}
		if (stage === "listening") onAudioData?.(audio, metadata);
	}

	function handleOpusFailure(reason: string) {
		console.warn(
			"[listener] Opus decoding unavailable — falling back to PCM:",
			reason,
		);
		listenerDiagnostics.record("codec.fallback");
		isOpusUnavailable = true;
		const channelId = chosenChannelId(snapshot.choice);
		if (isOnline() && channelId) requestChannel(channelId, "joining");
	}

	function handleServerError({ code, channelId }: ServerErrorMessage) {
		if (!isSubscriptionLoss(code)) return;
		const isAboutChoice =
			channelId === undefined
				? snapshot.choice === "tone"
				: channelId === chosenChannelId(snapshot.choice);
		if (!isAboutChoice) return;
		const isHostStillRestoring =
			stage === "resuming" && code === "subscription_unavailable";
		if (!isHostStillRestoring) {
			becomeIdle(code);
			return;
		}
		enter("awaiting-return");
		channelReturnTimer = setTimeout(
			() => becomeIdle(code),
			CHANNEL_RETURN_GRACE_MS,
		);
	}

	function resumeReturnedChannel() {
		if (stage !== "awaiting-return") return;
		const channelId = chosenChannelId(snapshot.choice);
		const returned = snapshot.channels.find(
			(channel) => channel.id === channelId,
		);
		if (returned) requestChannel(returned.id, "resuming");
	}

	function handleControl(message: ControlMessage) {
		switch (message.type) {
			case "listener_settings":
				publish({ animatedThemes: message.animatedThemes });
				return;
			case "channels":
				publish({
					channels: message.channels,
					config: message.config ?? snapshot.config,
				});
				resumeReturnedChannel();
				return;
			case "subscribed":
				if (message.channelId !== chosenChannelId(snapshot.choice)) return;
				listenerDiagnostics.record("transport.subscribed", {
					opus: message.codec === "opus",
				});
				playingLabel = message.channelName;
				enter("listening", { currentChannelId: message.channelId });
				return;
			case "debug_tone_started":
				if (snapshot.choice !== "tone") return;
				playingLabel = message.label;
				enter("listening", { currentChannelId: null });
				return;
			case "debug_tone_ended":
				if (snapshot.choice === "tone" && stage === "listening") becomeIdle();
				return;
			case "server_error":
				handleServerError(message);
		}
	}

	function handleEvent(event: StreamEvent) {
		switch (event.type) {
			case "open":
				handleOpened();
				return;
			case "control":
				handleControl(event.message);
				return;
			case "clock_sample":
				clockSamples = [...clockSamples, event.sample].slice(
					-CLOCK_SAMPLE_LIMIT,
				);
				publish({
					clockEstimate: selectBestClockEstimate(clockSamples),
				});
				return;
			case "audio":
				handleAudio(event.audio, event.metadata);
				return;
			case "codec_failed":
				handleOpusFailure(event.reason);
				return;
			case "closed":
				handleClosed(event.code);
				return;
			case "error":
				listenerDiagnostics.record("transport.error");
		}
	}

	return {
		snapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		open() {
			transport = createTransport();
			connect();
		},
		close() {
			clearTimeout(reconnectTimer);
			clearTimeout(channelReturnTimer);
			socket?.close();
			socket = null;
			transport?.dispose();
			transport = null;
		},
		joinChannel(channelId) {
			publish({ choice: { channelId }, subscriptionLoss: null });
			if (isOnline()) requestChannel(channelId, "joining");
		},
		playDebugTone({ frequencyHz = 440, gain = 0.12, durationMs = 3000 } = {}) {
			const choice = isOnline() ? "tone" : null;
			publish({ choice, subscriptionLoss: null });
			if (!choice) return;
			socket?.stopDecoding();
			send({ type: "subscribe_debug_tone", frequencyHz, gain, durationMs });
			enter("joining");
		},
		leave() {
			if (!isOnline()) return;
			send({ type: "unsubscribe" });
			becomeIdle();
		},
		setOnAudioData(callback) {
			onAudioData = callback;
		},
	};
}
