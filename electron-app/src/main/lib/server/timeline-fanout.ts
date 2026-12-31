import type { Diagnostics } from "@discofish/protocol";
import WebSocket from "ws";
import { encodeControlMessage } from "../../../shared/listener-messages";
import { OPUS_QUIET_SPELL_MS } from "../../../shared/opus-frames";
import {
	encodeTimelineAudioPacket,
	type TimelineAudioMetadata,
	type TimelineKind,
} from "../../../shared/timeline-protocol";
import { CHANNELS, SAMPLE_RATE } from "./audio-config";
import type { AudioPacketEncoder } from "./audio-processing";
import { float32View } from "./audio-samples";
import {
	WS_BACKPRESSURE_HARD_LIMIT_BYTES,
	WS_BACKPRESSURE_SOFT_LIMIT_BYTES,
} from "./backpressure";
import type { ListenerSessions } from "./listener-sessions";
import type { PerfMetrics } from "./perf-metrics";
import {
	claimTimelineFrames,
	claimTimelineFramesAfterPause,
	getTimelineKey,
	isRealTimePace,
	packetMs,
	startsAfterGap,
	type TimelineClaim,
	type TimelineCounter,
} from "./timeline";
import type { TimelineEncoders } from "./timeline-encoders";

const BACKPRESSURE_DIAGNOSTIC_INTERVAL_MS = 1000;
const BACKPRESSURE_DISCONNECT_MESSAGE = encodeControlMessage({
	type: "server_error",
	code: "backpressure_disconnect",
	message:
		"You were disconnected because your connection couldn't keep up with the audio stream. Try reconnecting.",
});

type BackpressureOutcome = "frame_dropped" | "disconnected";

type TimelineFanoutDeps = {
	frameCounters: Map<string, TimelineCounter>;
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
	stop(): void;
};

type HeldPacket = {
	timelineKind: TimelineKind;
	timelineId: string;
	payload: Buffer;
	clients: Iterable<WebSocket>;
	frameCount: number;
	arrivedAtMs: number;
};

type ArrivalPattern = {
	burstFrames: number;
	lastArrivedAtMs: number;
	lastFrameCount: number;
	recentBurstFrames: number[];
};

type HeldBurst = {
	packets: HeldPacket[];
	counter: TimelineCounter | undefined;
	timer: NodeJS.Timeout;
};

// A stall long enough to leave a gap leaves at least this much audio waiting,
// and more than one recorder period. A pause's first period can be several
// packets at once: three with a 2048-frame quantum, nine with 8192.
const MIN_STALL_BACKLOG_MS = 70;
// Enough of a timeline's latest bursts to have seen its recorder's whole period
// however the packets fall across periods.
const RECENT_BURSTS = 8;
// The capture helper hands audio over a local socket, so a packet it sent just
// before a stall arrives on its own, a few milliseconds ahead of the backlog. A
// large-quantum recorder's next period comes about 21ms after the last.
const BACKLOG_FOLLOWS_WITHIN_MS = 15;

function burstMs(packets: HeldPacket[]) {
	let frames = 0;
	for (const packet of packets) frames += packet.frameCount;
	return packetMs(frames);
}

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
	frameCounters,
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

	const heldBursts = new Map<string, HeldBurst>();
	const arrivalPatterns = new WeakMap<TimelineCounter, ArrivalPattern>();

	// A recorder hands over each period at once, so packets in steady flow
	// arrive in bursts as large as a period.
	function noteSteadyArrival(
		timelineKey: string,
		frameCount: number,
		nowMs: number,
	) {
		const counter = frameCounters.get(timelineKey);
		if (!counter) return;
		let pattern = arrivalPatterns.get(counter);
		if (!pattern) {
			pattern = {
				burstFrames: 0,
				lastArrivedAtMs: nowMs,
				lastFrameCount: 0,
				recentBurstFrames: [],
			};
			arrivalPatterns.set(counter, pattern);
		}
		const startsBurst = isRealTimePace(
			pattern.lastArrivedAtMs,
			pattern.lastFrameCount,
			nowMs,
		);
		if (startsBurst && pattern.burstFrames > 0) {
			pattern.recentBurstFrames.push(pattern.burstFrames);
			if (pattern.recentBurstFrames.length > RECENT_BURSTS)
				pattern.recentBurstFrames.shift();
			pattern.burstFrames = 0;
		}
		pattern.burstFrames += frameCount;
		pattern.lastArrivedAtMs = nowMs;
		pattern.lastFrameCount = frameCount;
	}

	function recorderPeriodMs(counter: TimelineCounter | undefined) {
		const pattern = counter && arrivalPatterns.get(counter);
		if (!pattern) return 0;
		return packetMs(
			Math.max(pattern.burstFrames, ...pattern.recentBurstFrames),
		);
	}

	function isStallBacklog(held: HeldBurst) {
		const heldMs = burstMs(held.packets);
		return (
			heldMs >= MIN_STALL_BACKLOG_MS && heldMs > recorderPeriodMs(held.counter)
		);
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

	// The first packet after a gap starts either a pause's new audio or a
	// stall's backlog. A backlog follows it in a burst; a pause's first recorder
	// period is no larger than the bursts before the gap, and belongs on the wall
	// clock.
	function holdPacket(timelineKey: string, packet: HeldPacket) {
		const timer = setTimeout(
			() => releaseHeldBurst(timelineKey),
			packetMs(packet.frameCount),
		);
		timer.unref();
		heldBursts.set(timelineKey, {
			packets: [packet],
			counter: frameCounters.get(timelineKey),
			timer,
		});
	}

	function releaseHeldBurst(timelineKey: string) {
		const held = heldBursts.get(timelineKey);
		if (!held) return;
		heldBursts.delete(timelineKey);
		clearTimeout(held.timer);
		const timelineWasRetired = frameCounters.get(timelineKey) !== held.counter;
		if (timelineWasRetired) return;
		if (isStallBacklog(held)) {
			// A packet the helper sent just before the stall arrives ahead of the
			// rest, but it belongs to the same backlog.
			const backlogArrivedAtMs =
				held.packets[held.packets.length - 1].arrivedAtMs;
			for (const packet of held.packets)
				deliverHeld(
					timelineKey,
					packet,
					claimTimelineFrames,
					backlogArrivedAtMs,
				);
			return;
		}
		const [first, ...rest] = held.packets;
		deliverHeld(
			timelineKey,
			first,
			claimTimelineFramesAfterPause,
			first.arrivedAtMs,
		);
		for (const packet of rest)
			deliverHeld(timelineKey, packet, claimTimelineFrames, packet.arrivedAtMs);
	}

	function deliverHeld(
		timelineKey: string,
		packet: HeldPacket,
		claimFrames: typeof claimTimelineFrames,
		arrivedAtMs: number,
	) {
		deliver(
			packet.timelineKind,
			packet.timelineId,
			packet.payload,
			packet.clients,
			claimFrames(frameCounters, timelineKey, packet.frameCount, arrivedAtMs),
		);
	}

	// A pause's first recorder period comes within one packet; a stall's backlog
	// comes in a burst, which may follow a packet that was already on its way.
	function isPartOfBurst(held: HeldBurst, nowMs: number) {
		const [first] = held.packets;
		const latest = held.packets[held.packets.length - 1];
		const isBacklogFollowingFirst =
			nowMs - first.arrivedAtMs < BACKLOG_FOLLOWS_WITHIN_MS;
		return (
			isBacklogFollowingFirst ||
			!isRealTimePace(latest.arrivedAtMs, latest.frameCount, nowMs)
		);
	}

	return {
		send(timelineKind, timelineId, payload, clients) {
			const timelineKey = getTimelineKey(timelineKind, timelineId);
			const nowMs = performance.now();
			const packet = {
				timelineKind,
				timelineId,
				payload,
				clients,
				frameCount: frameCountOf(payload),
				arrivedAtMs: nowMs,
			};
			const held = heldBursts.get(timelineKey);
			if (held && isPartOfBurst(held, nowMs)) {
				held.packets.push(packet);
				return;
			}
			releaseHeldBurst(timelineKey);
			if (startsAfterGap(frameCounters, timelineKey, nowMs)) {
				holdPacket(timelineKey, packet);
				return;
			}
			deliver(
				timelineKind,
				timelineId,
				payload,
				clients,
				claimTimelineFrames(
					frameCounters,
					timelineKey,
					packet.frameCount,
					nowMs,
				),
			);
			noteSteadyArrival(timelineKey, packet.frameCount, nowMs);
		},
		stop() {
			for (const held of heldBursts.values()) clearTimeout(held.timer);
			heldBursts.clear();
		},
	};
}
