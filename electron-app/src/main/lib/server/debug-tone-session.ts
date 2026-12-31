import WebSocket from "ws";
import { encodeControlMessage } from "../../../shared/listener-messages";
import { CHANNELS, SAMPLE_RATE } from "./audio-config";
import { bufferFromSamples } from "./audio-samples";
import { sendStateChange } from "./backpressure";
import { generateDebugTonePacket } from "./debug-tone";
import type { ListenerSession, ListenerSessions } from "./listener-sessions";
import { resetTimelineCounter, type TimelineCounter } from "./timeline";
import type { TimelineFanout } from "./timeline-fanout";

type ToneLimit = { minimum: number; maximum: number; fallback: number };

const FREQUENCY_LIMIT_HZ: ToneLimit = {
	minimum: 80,
	maximum: 2000,
	fallback: 440,
};
const GAIN_LIMIT: ToneLimit = { minimum: 0, maximum: 0.5, fallback: 0.12 };
const DURATION_LIMIT_MS: ToneLimit = {
	minimum: 500,
	maximum: 10000,
	fallback: 3000,
};
const FRAMES_PER_PACKET = 4800; // 100ms at 48kHz, fewer mobile buffer boundaries
const PACKET_INTERVAL_MS = 100;
const FADE_SECONDS = 0.035;
// Each tone costs an encode and a send every 100ms, for a few bytes from a peer
// with no code or token. Thousands of them take audio away from real listeners.
const MAX_ACTIVE_TONES = 8;
const TONES_BUSY_MESSAGE = encodeControlMessage({
	type: "server_error",
	code: "subscription_unavailable",
	message: "Too many test tones are playing. Try again in a moment.",
});

type DebugToneRequest = {
	frequencyHz: number;
	gain: number;
	durationMs: number;
};

type DebugToneDeps = {
	sessions: Pick<ListenerSessions, "get">;
	fanout: TimelineFanout;
	frameCounters: Map<string, TimelineCounter>;
};

export type DebugTones = {
	readonly activeCount: number;
	start(
		ws: WebSocket,
		session: ListenerSession,
		request: DebugToneRequest,
	): void;
	stop(ws: WebSocket): string | undefined;
	stopAll(): void;
};

function withinLimit(value: number, limit: ToneLimit): number {
	if (!Number.isFinite(value)) return limit.fallback;
	return Math.min(limit.maximum, Math.max(limit.minimum, value));
}

export function createDebugTones({
	sessions,
	fanout,
	frameCounters,
}: DebugToneDeps): DebugTones {
	const timers = new Map<WebSocket, ReturnType<typeof setInterval>>();

	function stop(ws: WebSocket): string | undefined {
		clearInterval(timers.get(ws));
		timers.delete(ws);
		const session = sessions.get(ws);
		const debugToneId = session?.debugToneId;
		if (!session || !debugToneId) return undefined;
		resetTimelineCounter(frameCounters, "stream", debugToneId);
		session.debugToneId = undefined;
		return debugToneId;
	}

	function finish(ws: WebSocket) {
		const debugToneId = stop(ws);
		if (!debugToneId) return;
		sendStateChange(
			ws,
			encodeControlMessage({ type: "stream_ended", streamId: debugToneId }),
		);
	}

	function start(
		ws: WebSocket,
		session: ListenerSession,
		request: DebugToneRequest,
	) {
		stop(ws);
		if (timers.size >= MAX_ACTIVE_TONES) {
			sendStateChange(ws, TONES_BUSY_MESSAGE);
			return;
		}
		const frequencyHz = withinLimit(request.frequencyHz, FREQUENCY_LIMIT_HZ);
		const gain = withinLimit(request.gain, GAIN_LIMIT);
		const durationMs = withinLimit(request.durationMs, DURATION_LIMIT_MS);
		const roundedFrequency = Math.round(frequencyHz);
		const debugToneId = `debug_tone_${roundedFrequency}hz_${session.id}`;
		session.debugToneId = debugToneId;

		let phase = 0;
		let emittedFrames = 0;
		const totalFrames = Math.round((durationMs / 1000) * SAMPLE_RATE);
		const fadeFrames = Math.min(
			Math.round(FADE_SECONDS * SAMPLE_RATE),
			totalFrames / 2,
		);

		const emitTonePacket = () => {
			if (ws.readyState !== WebSocket.OPEN) {
				stop(ws);
				return;
			}
			const remainingFrames = totalFrames - emittedFrames;
			if (remainingFrames <= 0) {
				finish(ws);
				return;
			}

			const packetFrames = Math.min(FRAMES_PER_PACKET, remainingFrames);
			const tonePacket = generateDebugTonePacket({
				packetFrames,
				channels: CHANNELS,
				sampleRate: SAMPLE_RATE,
				frequencyHz,
				gain,
				emittedFrames,
				totalFrames,
				fadeFrames,
				phase,
			});
			phase = tonePacket.nextPhase;
			emittedFrames += packetFrames;
			fanout.send(
				"stream",
				debugToneId,
				bufferFromSamples(tonePacket.samples),
				[ws],
			);

			if (emittedFrames >= totalFrames) finish(ws);
		};

		sendStateChange(
			ws,
			encodeControlMessage({
				type: "subscribed",
				streamId: debugToneId,
				appName: `Debug tone ${roundedFrequency}Hz`,
			}),
		);
		emitTonePacket();
		timers.set(ws, setInterval(emitTonePacket, PACKET_INTERVAL_MS));
	}

	return {
		get activeCount() {
			return timers.size;
		},
		start,
		stop,
		stopAll() {
			for (const timer of timers.values()) clearInterval(timer);
			timers.clear();
		},
	};
}
