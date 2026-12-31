import { spawn } from "node:child_process";
import { CHANNELS, SAMPLE_RATE } from "./audio-frames";

// WirePlumber otherwise relinks a recorder whose target has gone to the default
// source, which is the host's microphone, and it goes out to every listener until
// the next poll notices. WirePlumber 0.4 (Ubuntu 24.04, Debian 12) ignores
// node.dont-fallback and only honours node.dont-reconnect.
const STAY_ON_TARGET =
	"{ node.dont-fallback = true node.dont-reconnect = true node.linger = true }";

export type StreamRecording = {
	readonly hasReceivedAudio: boolean;
	stop(): void;
};

export type PwRecordOptions = {
	serial: number;
	outputArgs: string[];
	onAudio(audio: Buffer): void;
	onFailedToStart(error: Error): void;
	onExit(code: number | null): void;
};

/**
 * Records one stream by its serial with pw-record, which links to the stream
 * without rerouting it, so the app keeps playing to the speakers.
 */
export function startPwRecord({
	serial,
	outputArgs,
	onAudio,
	onFailedToStart,
	onExit,
}: PwRecordOptions): StreamRecording {
	const child = spawn(
		"pw-record",
		[
			"--target",
			String(serial),
			"--properties",
			STAY_ON_TARGET,
			"--rate",
			String(SAMPLE_RATE),
			"--channels",
			String(CHANNELS),
			"--format",
			"f32",
			"--latency",
			"20ms",
			...outputArgs,
		],
		{ stdio: ["ignore", "pipe", "pipe"] },
	);
	let hasReceivedAudio = false;
	let isStopped = false;

	child.stdout.on("data", (audio: Buffer) => {
		if (isStopped) return;
		hasReceivedAudio = true;
		onAudio(audio);
	});
	child.stderr.on("data", (text: Buffer) => {
		if (!isStopped) process.stderr.write(`[pw-record:${serial}] ${text}`);
	});
	child.on("error", (error) => {
		if (!isStopped) onFailedToStart(error);
	});
	child.on("exit", (code) => {
		if (!isStopped) onExit(code);
	});

	return {
		get hasReceivedAudio() {
			return hasReceivedAudio;
		},
		stop() {
			isStopped = true;
			// A child that never started has pid 0, and signalling that would stop
			// this whole process group.
			const hasStarted = child.pid !== undefined;
			if (hasStarted) child.kill("SIGTERM");
		},
	};
}
