import type { Diagnostics } from "@discofish/protocol";
import WebSocket from "ws";
import { encodeControlMessage } from "../../../shared/listener-messages";
import { OPUS_QUIET_SPELL_MS } from "../../../shared/opus-frames";
import {
	encodeTimelineAudioPacket,
	type TimelineAudioMetadata,
	type TimelineKind,
} from "../../../shared/timeline-protocol";
import {
	WS_BACKPRESSURE_HARD_LIMIT_BYTES,
	WS_BACKPRESSURE_SOFT_LIMIT_BYTES,
} from "../../listeners/backpressure";
import type { ListenerSessions } from "../../listeners/listener-sessions";
import type { PerfMetrics } from "../../monitoring/perf-metrics";
import { CHANNELS, SAMPLE_RATE } from "../audio-config";
import type { AudioPacketEncoder } from "../audio-processing";
import { float32View } from "../audio-samples";
import { getTimelineKey, Timeline } from "./timeline";
import type { TimelineEncoders } from "./timeline-encoders";
import type { TimelineClaim } from "./timeline-position";

const BACKPRESSURE_DIAGNOSTIC_INTERVAL_MS = 1000;
const BACKPRESSURE_DISCONNECT_MESSAGE = encodeControlMessage({
	type: "server_error",
	code: "backpressure_disconnect",
	message:
		"You were disconnected because your connection couldn't keep up with the audio stream. Try reconnecting.",
});

type BackpressureOutcome = "frame_dropped" | "disconnected";

type TimelineFanoutDeps = {
	encoders: Pick<TimelineEncoders, "encoderFor" | "release">;
	sessions: Pick<ListenerSessions, "receivesOpus" | "hasOpusSubscribers">;
	metrics: Pick<PerfMetrics, "audio" | "recordSentAudio">;
	diagnostics: Diagnostics;
};

export type TimelineFanout = {
	send(
		timelineKind: TimelineKind,
		timelineId: string,
		payload: Buffer,
		clients: Iterable<WebSocket>,
	): void;
	retire(timelineKind: TimelineKind, timelineId: string): void;
	stop(): void;
	readonly timelineCount: number;
};

function isOverHardLimit(client: WebSocket) {
	return client.bufferedAmount > WS_BACKPRESSURE_HARD_LIMIT_BYTES;
}

function isOverSoftLimit(client: WebSocket) {
	return client.bufferedAmount > WS_BACKPRESSURE_SOFT_LIMIT_BYTES;
}

function frameCountOf(payload: Buffer) {
	return Math.floor(
		payload.byteLength / Float32Array.BYTES_PER_ELEMENT / CHANNELS,
	);
}

function encodePcmPacket(metadata: TimelineAudioMetadata, payload: Buffer) {
	return Buffer.from(
		encodeTimelineAudioPacket(
			metadata,
			new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength),
		),
	);
}

export function createTimelineFanout({
	encoders,
	sessions,
	metrics,
	diagnostics,
}: TimelineFanoutDeps): TimelineFanout {
	function recordBackpressure(client: WebSocket, outcome: BackpressureOutcome) {
		metrics.audio.framesDropped++;
		diagnostics.record(
			"audio.backpressure",
			{
				queuedBytes: client.bufferedAmount,
				disconnect: outcome === "disconnected",
			},
			BACKPRESSURE_DIAGNOSTIC_INTERVAL_MS,
		);
	}

	function disconnectSlowClient(client: WebSocket) {
		metrics.audio.hardBackpressureDisconnects++;
		recordBackpressure(client, "disconnected");
		try {
			client.send(BACKPRESSURE_DISCONNECT_MESSAGE);
			client.close(1008, "Backpressure");
		} catch {
			// ignore
		}
	}

	// Protect process heap: do not keep queueing real-time audio forever.
	// If a client is slow, drop frames; if severely behind, close it.
	function sendAudioToClient(client: WebSocket, packet: Buffer) {
		if (client.readyState !== WebSocket.OPEN) return;
		if (isOverHardLimit(client)) {
			disconnectSlowClient(client);
			return;
		}
		if (isOverSoftLimit(client)) {
			metrics.audio.softBackpressureDrops++;
			recordBackpressure(client, "frame_dropped");
			return;
		}
		client.send(packet);
		metrics.recordSentAudio(packet.byteLength);
	}

	const timelines = new Map<string, Timeline>();

	function timelineFor(timelineKey: string, nowMs: number): Timeline {
		let timeline = timelines.get(timelineKey);
		if (!timeline) {
			timeline = new Timeline(nowMs);
			timelines.set(timelineKey, timeline);
		}
		return timeline;
	}

	// Encode opus at most ONCE per timeline packet; every opus subscriber
	// then receives the same framed buffer. The encoder is dedicated to
	// this timeline so its predictive state stays continuous.
	const encodedUntilMs = new WeakMap<AudioPacketEncoder, number>();

	// An encoder holds back the end of what it was given. After a quiet spell
	// that is the audio before it, which a listener who joined during the quiet
	// has no decoder state to hide, so the timeline starts again from silence.
	function encoderForPacket(
		timelineKey: string,
		metadata: TimelineAudioMetadata,
	): AudioPacketEncoder {
		let encoder = encoders.encoderFor(timelineKey);
		const previousEndMs = encodedUntilMs.get(encoder);
		const followsQuiet =
			previousEndMs !== undefined &&
			metadata.serverTimeMs - previousEndMs >= OPUS_QUIET_SPELL_MS;
		if (followsQuiet) {
			encoders.release(timelineKey);
			encoder = encoders.encoderFor(timelineKey);
		}
		encodedUntilMs.set(
			encoder,
			metadata.serverTimeMs +
				(metadata.frameCount / metadata.sampleRate) * 1000,
		);
		return encoder;
	}

	function encodeOpusPacket(
		timelineKey: string,
		metadata: TimelineAudioMetadata,
		payload: Buffer,
	): Buffer | null {
		const encoder = encoderForPacket(timelineKey, metadata);
		if (!encoder.ready) return null;
		const encodeStart = performance.now();
		const opusPayload = encoder.encodePacket(float32View(payload));
		metrics.audio.framesEncoded++;
		metrics.audio.encodeTimes.push(performance.now() - encodeStart);
		if (!opusPayload) return null;
		return Buffer.from(
			encodeTimelineAudioPacket({ ...metadata, codec: "opus" }, opusPayload),
		);
	}

	function deliver(
		timelineKind: TimelineKind,
		timelineId: string,
		payload: Buffer,
		clients: Iterable<WebSocket>,
		claim: TimelineClaim,
	) {
		const timelineKey = getTimelineKey(timelineKind, timelineId);
		const metadata: TimelineAudioMetadata = {
			timelineKind,
			timelineId,
			...claim,
			codec: "pcm",
			frameCount: frameCountOf(payload),
			sampleRate: SAMPLE_RATE,
			channels: CHANNELS,
		};
		const opus = sessions.hasOpusSubscribers(timelineKey)
			? encodeOpusPacket(timelineKey, metadata, payload)
			: null;
		let pcm: Buffer | null = null;
		const packetFor = (client: WebSocket) => {
			if (opus && sessions.receivesOpus(client)) return opus;
			pcm ??= encodePcmPacket(metadata, payload);
			return pcm;
		};
		for (const client of clients) sendAudioToClient(client, packetFor(client));
	}

	return {
		get timelineCount() {
			return timelines.size;
		},
		send(timelineKind, timelineId, payload, clients) {
			const arrivedAtMs = performance.now();
			const timelineKey = getTimelineKey(timelineKind, timelineId);
			timelineFor(timelineKey, arrivedAtMs).add({
				frameCount: frameCountOf(payload),
				arrivedAtMs,
				deliver: (claim) =>
					deliver(timelineKind, timelineId, payload, clients, claim),
			});
		},
		retire(timelineKind, timelineId) {
			const timelineKey = getTimelineKey(timelineKind, timelineId);
			timelines.get(timelineKey)?.stop();
			timelines.delete(timelineKey);
			encoders.release(timelineKey);
		},
		stop() {
			for (const timeline of timelines.values()) timeline.stop();
		},
	};
}
