import { vi } from "vitest";
import { packOpusFrames } from "../../shared/opus-frames";
import {
	encodeTimelineAudioPacket,
	type TimelineAudioMetadata,
} from "../../shared/timeline-protocol";
import type { StreamSocket } from "../guest/connection/listener-stream-session";
import type { OpusFrameDecoder } from "../guest/connection/opus-stream-decoder";

export class FakeStreamSocket implements StreamSocket {
	static readonly OPEN = 1;
	static instances: FakeStreamSocket[] = [];
	binaryType: BinaryType = "blob";
	readyState = 0;
	onopen: ((event: Event) => void) | null = null;
	onmessage: ((event: MessageEvent) => void) | null = null;
	onclose: ((event: CloseEvent) => void) | null = null;
	onerror: ((event: Event) => void) | null = null;
	send = vi.fn();
	close = vi.fn();

	constructor(readonly url: string) {
		FakeStreamSocket.instances.push(this);
	}

	open() {
		this.readyState = FakeStreamSocket.OPEN;
		this.onopen?.(new Event("open"));
	}

	receive(data: unknown) {
		this.onmessage?.(new MessageEvent("message", { data }));
	}

	receiveJson(message: unknown) {
		this.receive(JSON.stringify(message));
	}

	drop(code: number) {
		this.readyState = 3;
		this.onclose?.(new CloseEvent("close", { code }));
	}

	sentMessages() {
		return this.send.mock.calls.map(([payload]) => JSON.parse(payload));
	}
}

export function timelineMetadata(
	overrides: Partial<TimelineAudioMetadata> = {},
): TimelineAudioMetadata {
	return {
		timelineId: "channel:red",
		timelineKind: "channel",
		firstFrameIndex: 0,
		frameCount: 2,
		sampleRate: 48000,
		channels: 2,
		serverTimeMs: 1000,
		codec: "pcm",
		...overrides,
	};
}

export function pcmPacket(samples: number[]): ArrayBuffer {
	return encodeTimelineAudioPacket(
		timelineMetadata({ frameCount: samples.length / 2 }),
		new Float32Array(samples),
	);
}

export function opusPacket(marker: number): ArrayBuffer {
	return encodeTimelineAudioPacket(
		timelineMetadata({ codec: "opus", frameCount: 1 }),
		packOpusFrames([new Uint8Array([marker])]),
	);
}

export function createReadyOpusDecoder(): OpusFrameDecoder {
	return {
		ready: Promise.resolve(),
		decodeFrames: (frames) => ({
			channelData: [
				new Float32Array([frames[0][0]]),
				new Float32Array([-frames[0][0]]),
			],
			samplesDecoded: 1,
			sampleRate: 48000,
		}),
		free: vi.fn(),
	};
}

export async function flushMicrotasks() {
	for (let index = 0; index < 8; index++) {
		await Promise.resolve();
	}
}
