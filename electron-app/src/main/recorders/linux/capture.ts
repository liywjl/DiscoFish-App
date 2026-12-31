import { AudioFrameAssembler, frameHasSound } from "./audio-frames";
import { SYSTEM_AUDIO_ID } from "./input-ids";
import type { CaptureTarget } from "./inputs";
import type { AudioGraph, AudioTarget } from "./pipewire";
import { type StreamRecording, startPwRecord } from "./pw-record";
import type { RunningApp } from "./running-apps";
import { StreamFollower } from "./stream-follower";

/**
 * A player that closes its stream between tracks comes back on a new one, and all
 * it plays before the next look is lost, so look often for a while once audio stops.
 */
export const QUICK_LOOK_MS = 250;
const QUICK_LOOK_WINDOW_MS = 30_000;
/**
 * A stream moved to an output with a different channel count keeps its serial,
 * but its links to the recorder go and nothing restores them, so the recorder
 * falls quiet. A paused stream may look the same, and a new recorder does it no harm.
 */
const RECORDER_QUIET_MS = 2_000;

type CaptureEvents = {
	onFrame(frame: Buffer): void;
	onError(message: string): void;
};

/**
 * One input being shared. An app capture follows an *app*, not a stream:
 * PipeWire only creates a stream node while an app is actually playing, so it
 * stays armed with nothing to record, attaches whenever the app starts, and
 * survives it pausing (Spotify between tracks) without ending the input.
 */
export class Capture {
	readonly label: string;
	readonly boundSerial: number | null;
	app: RunningApp | null;
	private readonly follower = new StreamFollower();
	private recorder: StreamRecording | null = null;
	private lastRecordedAtMs = Date.now();
	/** Recorders that failed in a row without producing any audio. */
	private failedRecorders = 0;
	private hasStopped = false;

	constructor(
		readonly id: number,
		readonly streamId: string,
		target: CaptureTarget,
		private readonly recorderOutputArgs: string[],
		private readonly events: CaptureEvents,
	) {
		this.label = target.label;
		this.app = target.app;
		this.boundSerial = target.boundSerial;
	}

	get isRecording(): boolean {
		return this.recorder !== null;
	}

	get isStopped(): boolean {
		return this.hasStopped;
	}

	get hasJustGoneQuiet(): boolean {
		const quietForMs = Date.now() - this.lastRecordedAtMs;
		return quietForMs >= QUICK_LOOK_MS && quietForMs < QUICK_LOOK_WINDOW_MS;
	}

	chooseStream(
		{ system, streams }: AudioGraph,
		isLeftToThisApp: (stream: AudioTarget) => boolean,
	): number | null {
		if (this.id === SYSTEM_AUDIO_ID) return system?.serial ?? null;
		if (this.boundSerial === null)
			return this.follower.next(streams.filter(isLeftToThisApp));
		// Bound to one stream: it's valid only while that exact serial lives.
		// Serials are never reused, so it can never come back.
		const isStillPlaying = streams.some(
			({ serial }) => serial === this.boundSerial,
		);
		return isStillPlaying ? this.boundSerial : null;
	}

	record(serial: number | null): void {
		if (this.hasStopped) return;
		const isOnThatStream = this.isRecording && serial === this.follower.serial;
		if (serial !== null && isOnThatStream) {
			if (this.hasRecorderGoneQuiet()) this.replaceRecorder(serial);
			return;
		}
		const wasRecording = this.isRecording;
		this.detachRecorder();
		if (serial !== null) {
			this.follower.moveTo(serial);
			this.attachRecorder(serial);
			return;
		}
		if (wasRecording) {
			console.log(`[linux] ${this.label}: audio stopped, waiting`);
		}
	}

	stop(): void {
		this.hasStopped = true;
		this.detachRecorder();
	}

	private hasRecorderGoneQuiet(): boolean {
		return (
			this.recorder?.hasReceivedAudio === true &&
			Date.now() - this.lastRecordedAtMs >= RECORDER_QUIET_MS
		);
	}

	/**
	 * The stream is the same one, so a pause after it played is still a pause
	 * between songs, not a reason to move to another of the app's streams.
	 */
	private replaceRecorder(serial: number): void {
		this.recorder?.stop();
		this.attachRecorder(serial);
	}

	private detachRecorder(): void {
		this.recorder?.stop();
		this.recorder = null;
		this.follower.leave();
	}

	private attachRecorder(serial: number): void {
		const frames = new AudioFrameAssembler(this.id, (frame) =>
			this.handleFrame(frame),
		);
		this.recorder = startPwRecord({
			serial,
			outputArgs: this.recorderOutputArgs,
			onAudio: (audio) => {
				this.failedRecorders = 0;
				this.lastRecordedAtMs = Date.now();
				frames.push(audio);
			},
			onFailedToStart: (error) => {
				this.detachRecorder();
				console.error(
					`[linux] pw-record failed for ${this.label}:`,
					error.message,
				);
				this.events.onError(
					`Failed to capture ${this.label}: ${error.message}`,
				);
			},
			// The app stopping playback ends the stream and so exits pw-record. That's
			// expected, not an error: the next look re-attaches when it plays again.
			onExit: (code) => {
				this.detachRecorder();
				if (code) this.noteFailedRecorder(code);
				console.log(`[linux] ${this.label}: stream ended, waiting for audio`);
			},
		});
		console.log(`[linux] ${this.label}: recording serial ${serial}`);
	}

	private handleFrame(frame: Buffer): void {
		if (frameHasSound(frame)) this.follower.hearSound();
		else if (this.follower.isLookingForSound) return;
		this.events.onFrame(frame);
	}

	/**
	 * One failure is normal when PipeWire restarts, and the next look recovers from
	 * it. A second in a row with no audio between is real, and one message covers
	 * the run of retries that follows.
	 */
	private noteFailedRecorder(exitCode: number): void {
		this.failedRecorders++;
		if (this.failedRecorders !== 2) return;
		const message = `Could not record ${this.label}: pw-record exited with code ${exitCode}.`;
		console.warn(`[linux] ${message}`);
		this.events.onError(message);
	}
}
