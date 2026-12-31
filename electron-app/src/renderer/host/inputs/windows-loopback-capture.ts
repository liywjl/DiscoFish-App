import { appStreamId } from "../../../shared/channel-input";
import type { CapturableApp } from "../../../shared/recorder-messages";

const SYSTEM_AUDIO_ID = 1;
const SYSTEM_AUDIO_NAME = "System Audio";
const SYSTEM_AUDIO_STREAM_ID = appStreamId({ id: SYSTEM_AUDIO_ID });
export const SYSTEM_AUDIO_SOURCE: CapturableApp = {
	id: SYSTEM_AUDIO_ID,
	title: "Everything playing on this computer",
	appPid: SYSTEM_AUDIO_ID,
	appName: SYSTEM_AUDIO_NAME,
};

const LOOPBACK_PROCESSOR = "discofish-loopback";
const LOOPBACK_WORKLET_URL = "/windows-audio-worklet.js";
const CAPTURE_SAMPLE_RATE = 48_000;
const FRAME_HEADER_BYTES = 8;
const FRAME_VERSION = 1;
// The worklet delivers 128-frame render quanta, but Opus only takes whole 10 or
// 20ms frames: anything shorter silently sends every listener raw PCM.
const FRAME_SAMPLES = 1920;

export type RecorderMessage = {
	type?: string;
	requestId?: string;
};

export interface LoopbackTransport {
	sendJson: (message: Record<string, unknown>) => void;
	sendFrame: (frame: ArrayBuffer) => void;
}

export interface LoopbackCapture {
	start: () => Promise<string>;
	stop: () => Promise<void>;
}

interface CaptureResources {
	media?: MediaStream;
	context?: AudioContext;
	processor?: AudioWorkletNode;
}

export function parseRecorderMessage(data: string): RecorderMessage | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(data);
	} catch {
		return null;
	}
	const isObject = typeof parsed === "object" && parsed !== null;
	if (!isObject || Array.isArray(parsed)) return null;
	const { type, requestId } = parsed as Record<string, unknown>;
	return {
		type: typeof type === "string" ? type : undefined,
		requestId: typeof requestId === "string" ? requestId : undefined,
	};
}

export function encodeLoopbackFrame(interleaved: Float32Array): ArrayBuffer {
	const frame = new ArrayBuffer(FRAME_HEADER_BYTES + interleaved.byteLength);
	const header = new DataView(frame);
	header.setUint32(0, FRAME_VERSION, true);
	header.setUint32(4, SYSTEM_AUDIO_ID, true);
	new Float32Array(frame, FRAME_HEADER_BYTES).set(interleaved);
	return frame;
}

function createFrameAssembler(send: (frame: ArrayBuffer) => void) {
	const pending = new Float32Array(FRAME_SAMPLES);
	let filled = 0;
	return (samples: Float32Array) => {
		let offset = 0;
		while (offset < samples.length) {
			const copied = Math.min(samples.length - offset, FRAME_SAMPLES - filled);
			pending.set(samples.subarray(offset, offset + copied), filled);
			filled += copied;
			offset += copied;
			if (filled === FRAME_SAMPLES) {
				send(encodeLoopbackFrame(pending));
				filled = 0;
			}
		}
	};
}

async function releaseResources({
	media,
	context,
	processor,
}: CaptureResources) {
	processor?.disconnect();
	for (const track of media?.getTracks() ?? []) track.stop();
	if (context && context.state !== "closed") {
		await context.close().catch(() => undefined);
	}
}

export function createLoopbackCapture(
	transport: LoopbackTransport,
): LoopbackCapture {
	let capture: Required<CaptureResources> | null = null;
	let starting: Promise<string> | null = null;
	let latestAttemptId = 0;

	async function open(attemptId: number) {
		const resources: CaptureResources = {};
		const assertCurrent = () => {
			if (attemptId !== latestAttemptId)
				throw new Error("System audio capture was stopped before it started.");
		};
		let opened = false;
		try {
			const media = await navigator.mediaDevices.getDisplayMedia({
				audio: true,
				video: true,
			});
			resources.media = media;
			for (const track of media.getVideoTracks()) track.stop();
			if (media.getAudioTracks().length === 0) {
				throw new Error("Windows did not provide a system audio track.");
			}
			assertCurrent();

			const context = new AudioContext({ sampleRate: CAPTURE_SAMPLE_RATE });
			resources.context = context;
			await context.resume();
			await context.audioWorklet.addModule(LOOPBACK_WORKLET_URL);
			assertCurrent();

			const source = context.createMediaStreamSource(media);
			const processor = new AudioWorkletNode(context, LOOPBACK_PROCESSOR);
			resources.processor = processor;
			const silent = context.createGain();
			silent.gain.value = 0;
			source.connect(processor);
			processor.connect(silent);
			silent.connect(context.destination);
			const assembleFrames = createFrameAssembler(transport.sendFrame);
			processor.port.onmessage = (event: MessageEvent<Float32Array>) => {
				assembleFrames(event.data);
			};

			capture = { media, context, processor };
			opened = true;
			transport.sendJson({
				type: "register_stream",
				streamId: SYSTEM_AUDIO_STREAM_ID,
				appPid: SYSTEM_AUDIO_ID,
				appName: SYSTEM_AUDIO_NAME,
			});
			return SYSTEM_AUDIO_STREAM_ID;
		} finally {
			if (!opened) await releaseResources(resources);
		}
	}

	function start() {
		if (capture) return Promise.resolve(SYSTEM_AUDIO_STREAM_ID);
		if (starting) return starting;
		latestAttemptId += 1;
		const attempt = open(latestAttemptId).finally(() => {
			if (starting === attempt) starting = null;
		});
		starting = attempt;
		return attempt;
	}

	async function stop() {
		latestAttemptId += 1;
		starting = null;
		const running = capture;
		capture = null;
		if (!running) return;
		transport.sendJson({
			type: "stop_stream",
			streamId: SYSTEM_AUDIO_STREAM_ID,
		});
		await releaseResources(running);
	}

	return { start, stop };
}
