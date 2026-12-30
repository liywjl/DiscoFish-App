import { OpusDecoder } from "opus-decoder";
import {
	OPUS_QUIET_SPELL_MS,
	unpackOpusFrames,
} from "../../shared/opus-frames";
import type { TimelineAudioMetadata } from "../../shared/timeline-protocol";

/**
 * Minimal surface of the `opus-decoder` WASM decoder, injectable for tests.
 */
export interface OpusFrameDecoder {
	ready: Promise<unknown>;
	decodeFrames(frames: Uint8Array[]): {
		channelData: Float32Array[];
		samplesDecoded: number;
		sampleRate: number;
	};
	free(): void;
}

export const DEFAULT_MAX_QUEUED_PACKETS = 30;
// How many times the queue limit a restarted decoder may hold: about six
// seconds of 20ms packets at the default limit.
const RESTART_QUEUE_FACTOR = 10;
// The host's encoder holds back this much of what it was given. After a quiet
// spell, the first audio decoded is what the host played just before it went
// quiet: a pause, a track change, a stream that closed. Played now, ahead of
// whatever comes next, it is a blip of the old audio.
const ENCODER_DELAY_FRAMES = 312;

/**
 * Re-interleave planar channel data into [L, R, L, R, ...] Float32 samples,
 * matching the layout the PCM path delivers.
 */
export function interleaveChannelData(
	channelData: Float32Array[],
	samplesDecoded: number,
): Float32Array<ArrayBuffer> {
	const channels = channelData.length;
	const out = new Float32Array(samplesDecoded * channels);
	for (let ch = 0; ch < channels; ch++) {
		const data = channelData[ch];
		for (let i = 0; i < samplesDecoded; i++) {
			out[i * channels + ch] = data[i];
		}
	}
	return out;
}

function silenceHeldBackAudio(channelData: Float32Array[]) {
	for (const channel of channelData) channel.fill(0, 0, ENCODER_DELAY_FRAMES);
}

interface QueuedPacket {
	audioData: ArrayBuffer;
	metadata: TimelineAudioMetadata;
}

export interface OpusStreamDecoderOptions {
	/** Receives interleaved Float32 PCM exactly as the PCM path delivers it. */
	onDecoded: (
		pcm: Float32Array<ArrayBuffer>,
		metadata: TimelineAudioMetadata,
	) => void;
	/**
	 * Called once when the decoder is unusable (WASM init failed, decode
	 * threw). The caller should fall back to a pcm subscription.
	 */
	onError: (error: unknown) => void;
	/** Test hook: substitute the WASM decoder. */
	createDecoder?: () => OpusFrameDecoder;
	maxQueuedPackets?: number;
}

// Without WebAssembly (iOS Lockdown Mode, a browser running sites without its
// JIT) opus-decoder never becomes ready and never says why, so the listener
// would wait in silence instead of falling back to PCM.
function createWasmDecoder(): OpusFrameDecoder {
	if (typeof WebAssembly === "undefined")
		throw new Error("WebAssembly is unavailable");
	return new OpusDecoder() as unknown as OpusFrameDecoder;
}

/**
 * Decodes opus timeline packets back to interleaved Float32 PCM.
 *
 * Initialization is async (`decoder.ready`); packets that arrive before the
 * decoder is ready are buffered in a small queue (oldest dropped beyond
 * `maxQueuedPackets`) and flushed in order once ready. Any failure puts the
 * instance in a terminal failed state and fires `onError` exactly once.
 */
export class OpusStreamDecoder {
	private decoder: OpusFrameDecoder | null = null;
	private state: "initializing" | "ready" | "failed" = "initializing";
	private queue: QueuedPacket[] = [];
	private destroyed = false;
	private hasBeenReady = false;
	private readonly maxQueuedPackets: number;
	private readonly onDecoded: OpusStreamDecoderOptions["onDecoded"];
	private readonly onError: OpusStreamDecoderOptions["onError"];
	private previousPacketEndMs: number | null = null;
	private silencesNextPacket = false;
	private readonly createDecoder: () => OpusFrameDecoder;

	constructor(options: OpusStreamDecoderOptions) {
		this.maxQueuedPackets =
			options.maxQueuedPackets ?? DEFAULT_MAX_QUEUED_PACKETS;
		this.onDecoded = options.onDecoded;
		this.onError = options.onError;
		this.createDecoder = options.createDecoder ?? createWasmDecoder;
		this.startDecoder();
	}

	private startDecoder(): void {
		let decoder: OpusFrameDecoder;
		try {
			decoder = this.createDecoder();
		} catch (err) {
			this.fail(err);
			return;
		}
		this.decoder = decoder;
		this.state = "initializing";

		Promise.resolve(decoder.ready)
			.then(() => {
				if (this.destroyed || this.decoder !== decoder) return;
				if (this.state !== "initializing") return;
				this.state = "ready";
				this.hasBeenReady = true;
				const queued = this.queue;
				this.queue = [];
				for (const [index, packet] of queued.entries()) {
					if (this.state !== "ready") {
						this.holdForRestart(queued.slice(index));
						return;
					}
					this.decodeNow(packet.audioData, packet.metadata);
				}
			})
			.catch((err) => this.fail(err));
	}

	// Sound that came back after another quiet spell started the decoder afresh
	// again, so the rest waits for that one.
	private holdForRestart(packets: QueuedPacket[]): void {
		if (this.state === "initializing") this.queue.push(...packets);
	}

	get isReady(): boolean {
		return this.state === "ready";
	}

	get isFailed(): boolean {
		return this.state === "failed";
	}

	get queuedPacketCount(): number {
		return this.queue.length;
	}

	/**
	 * Handle one opus timeline packet (the audio section of a decoded v2
	 * packet). Decodes immediately when ready, otherwise queues.
	 */
	push(audioData: ArrayBuffer, metadata: TimelineAudioMetadata): void {
		if (this.destroyed || this.state === "failed") return;
		if (this.state === "initializing") {
			this.queue.push({ audioData, metadata });
			// A restart after a quiet spell is ready within moments, so what it
			// holds arrived together, as after a stalled link, and is still due.
			// It keeps a few seconds of it in case the restart never finishes.
			const limit = this.hasBeenReady
				? this.maxQueuedPackets * RESTART_QUEUE_FACTOR
				: this.maxQueuedPackets;
			while (this.queue.length > limit) {
				this.queue.shift();
			}
			return;
		}
		this.decodeNow(audioData, metadata);
	}

	private decodeNow(
		audioData: ArrayBuffer,
		metadata: TimelineAudioMetadata,
	): void {
		// The host starts its encoder afresh after a quiet spell. A decoder that
		// carried on from the audio before it would misread the new encoder's
		// first packets as a loud burst, so it starts afresh too.
		if (this.followsQuiet(metadata)) {
			this.releaseDecoder();
			this.queue.push({ audioData, metadata });
			this.silencesNextPacket = true;
			this.startDecoder();
			return;
		}
		const decoder = this.decoder;
		if (!decoder) return;
		try {
			const frames = unpackOpusFrames(audioData);
			if (frames.length === 0) return;
			const result = decoder.decodeFrames(frames);
			if (!result || result.samplesDecoded <= 0) return;
			if (this.silencesNextPacket) silenceHeldBackAudio(result.channelData);
			this.silencesNextPacket = false;
			const interleaved = interleaveChannelData(
				result.channelData,
				result.samplesDecoded,
			);
			const outMetadata =
				metadata.frameCount === result.samplesDecoded
					? metadata
					: { ...metadata, frameCount: result.samplesDecoded };
			this.onDecoded(interleaved, outMetadata);
		} catch (err) {
			this.fail(err);
		}
	}

	private followsQuiet(metadata: TimelineAudioMetadata): boolean {
		const previousEndMs = this.previousPacketEndMs;
		this.previousPacketEndMs =
			metadata.serverTimeMs +
			(metadata.frameCount / metadata.sampleRate) * 1000;
		if (previousEndMs === null) return false;
		return metadata.serverTimeMs - previousEndMs >= OPUS_QUIET_SPELL_MS;
	}

	private fail(error: unknown): void {
		if (this.state === "failed") return;
		this.state = "failed";
		this.queue = [];
		this.releaseDecoder();
		if (!this.destroyed) this.onError(error);
	}

	destroy(): void {
		this.destroyed = true;
		this.queue = [];
		this.releaseDecoder();
	}

	private releaseDecoder(): void {
		const decoder = this.decoder;
		this.decoder = null;
		if (!decoder) return;
		try {
			decoder.free();
		} catch {
			// Decoder teardown failures are not actionable.
		}
	}
}
