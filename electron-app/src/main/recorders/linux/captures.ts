import { appStreamId } from "../../../shared/channel-input";
import type {
	CapturableApp,
	RecorderEvent,
} from "../../../shared/recorder-messages";
import { Capture, QUICK_LOOK_MS } from "./capture";
import { findCaptureTarget, listInputs } from "./inputs";
import { type AudioTarget, dumpAudioGraph } from "./pipewire";
import { isRestartOf } from "./restarted-app";
import { listRunningApps, type RunningApp } from "./running-apps";
import { type BelongsTo, loadStreamOwners } from "./stream-owners";

// One failed look is usually PipeWire restarting, so captures wait it out.
const FAILED_LOOKS_TO_REPORT = 5;
const RESTART_CHECK_MS = 5_000;
/** How often an armed capture looks for its app's stream to appear. */
const LOOK_MS = 1_500;

export type LinuxCapturesOptions = {
	send(event: RecorderEvent): void;
	sendFrame(frame: Buffer): void;
	onError(message: string): void;
};

type PendingStart = { isCancelled: boolean; finished: Promise<string> };

/** Every input being shared, kept on whatever stream its app is playing. */
export class LinuxCaptures {
	recorderOutputArgs = ["--raw", "-"];
	private readonly captures = new Map<string, Capture>();
	/** Stream ids whose capture is mid-startup, reserved before the first await. */
	private readonly starting = new Map<string, PendingStart>();
	/** Each channel's input stream ids, as the host last reported them. */
	private channelInputs: string[][] = [];
	private lookTimer: ReturnType<typeof setInterval> | null = null;
	private look: Promise<void> | null = null;
	private lastLookAtMs = 0;
	private lastRestartCheckAtMs = 0;
	private failedLooks = 0;
	private hasSeenAudioGraph = false;

	constructor(private readonly options: LinuxCapturesOptions) {}

	listInputs(): Promise<CapturableApp[]> {
		return listInputs((app) => this.followRestartedApp(app) ?? app.pid);
	}

	async placeInputs(channelInputs: string[][]): Promise<void> {
		this.channelInputs = channelInputs;
		if (this.captures.size > 0) await this.lookForStreams();
	}

	start(id: number, name: string): Promise<string> {
		const streamId = appStreamId({ id });
		if (this.captures.has(streamId)) return Promise.resolve(streamId);
		const current = this.starting.get(streamId);
		if (current) {
			// Asked to run again before a cancelled start finished: the start wins.
			current.isCancelled = false;
			return current.finished;
		}
		// Reserve the id before the first await: `captures` is only populated once
		// the app is resolved, so without this a second start for the same input
		// (double-click, or the server re-sending) would race past the guard and
		// leave duplicate recorders feeding one stream — only the last of which
		// stop could ever kill.
		const start: PendingStart = {
			isCancelled: false,
			finished: Promise.resolve(streamId),
		};
		this.starting.set(streamId, start);
		start.finished = this.open(id, streamId, name, start);
		return start.finished;
	}

	stop(streamId: string): void {
		const start = this.starting.get(streamId);
		if (start) start.isCancelled = true;
		this.end(streamId);
	}

	stopAll(): void {
		for (const start of this.starting.values()) start.isCancelled = true;
		for (const streamId of [...this.captures.keys()]) this.end(streamId);
	}

	/**
	 * Points each recorder at whatever stream its app is playing right now.
	 *
	 * Runs on a timer because pw-record does NOT exit when its target node goes
	 * away — it lingers, emitting nothing. Meanwhile an app that pauses and
	 * resumes (Spotify between tracks) comes back on a brand new serial, since
	 * PipeWire never reuses them. So a recorder left on the old serial would go
	 * quiet forever; detect the target moving and re-attach.
	 */
	lookForStreams(): Promise<void> {
		this.lastLookAtMs = Date.now();
		this.look ??= this.moveToCurrentStreams().finally(() => {
			this.look = null;
		});
		return this.look;
	}

	private async open(
		id: number,
		streamId: string,
		name: string,
		start: PendingStart,
	): Promise<string> {
		const capture = await this.registerOnceFound(id, streamId, name, start);
		await this.lookForStreams();
		if (!capture.isStopped) {
			const waiting = capture.isRecording ? "" : " (waiting for audio)";
			console.log(
				`[linux] capturing ${capture.label} as ${streamId}${waiting}`,
			);
		}
		return streamId;
	}

	private async registerOnceFound(
		id: number,
		streamId: string,
		name: string,
		start: PendingStart,
	): Promise<Capture> {
		try {
			const target = await findCaptureTarget(id, name);
			if (start.isCancelled)
				throw new Error("The capture was stopped before it started.");
			const capture = new Capture(
				id,
				streamId,
				target,
				this.recorderOutputArgs,
				{
					onFrame: this.options.sendFrame,
					onError: this.options.onError,
				},
			);
			this.register(capture);
			return capture;
		} finally {
			this.starting.delete(streamId);
		}
	}

	// Registers before looking for audio, so the input shows in the channel
	// immediately, even if the app is silent and there is nothing to record yet.
	private register(capture: Capture): void {
		this.captures.set(capture.streamId, capture);
		this.lookTimer ??= setInterval(() => {
			if (this.isLookDue()) void this.lookForStreams();
		}, QUICK_LOOK_MS);
		this.options.send({
			type: "register_stream",
			streamId: capture.streamId,
			appName: capture.label,
			appPid: capture.id,
		});
	}

	private end(streamId: string): void {
		const capture = this.captures.get(streamId);
		if (!capture) return;
		capture.stop();
		this.captures.delete(streamId);
		if (this.captures.size === 0 && this.lookTimer) {
			clearInterval(this.lookTimer);
			this.lookTimer = null;
		}
		this.options.send({ type: "stop_stream", streamId });
		console.log(`[linux] stopped capture ${streamId}`);
	}

	private isLookDue(): boolean {
		return (
			Date.now() - this.lastLookAtMs >= LOOK_MS ||
			[...this.captures.values()].some((capture) => capture.hasJustGoneQuiet)
		);
	}

	private async moveToCurrentStreams(): Promise<void> {
		const graph = await dumpAudioGraph();
		if (graph.unavailable) {
			this.noteFailedLook();
			return;
		}
		this.failedLooks = 0;
		this.hasSeenAudioGraph = true;
		const captures = [...this.captures.values()];
		const belongsTo = await this.loadOwnersFor(captures, graph.streams);
		await this.checkForRestartedApps(captures, graph.streams, belongsTo);
		for (const capture of captures) {
			const chosenSerials = this.serialsChosenBeside(capture, captures);
			// A stream chosen as an input of its own is already recorded, and a second
			// recorder would mix it with itself a few milliseconds apart.
			const serial = capture.chooseStream(
				graph,
				(stream) =>
					capture.app !== null &&
					!chosenSerials.has(stream.serial) &&
					belongsTo(stream, capture.app),
			);
			if (serial === null && capture.boundSerial !== null) {
				this.endBoundCapture(capture);
			} else {
				capture.record(serial);
			}
		}
	}

	private async loadOwnersFor(
		captures: Capture[],
		streams: AudioTarget[],
	): Promise<BelongsTo> {
		const followsAnApp = captures.some(({ app }) => app !== null);
		return followsAnApp ? loadStreamOwners(streams) : () => false;
	}

	// A stream capture's target can never return, so it ends rather than leave a
	// dead input registered. An app capture waits: the app may play again.
	private endBoundCapture(capture: Capture): void {
		if (capture.isStopped) return;
		console.log(`[linux] ${capture.label}: stream ended`);
		this.end(capture.streamId);
	}

	/**
	 * Streams chosen as inputs of their own in a channel this capture is in.
	 * Other channels have other listeners, who hear such a stream only once.
	 * Until the host places a new capture, every chosen stream counts.
	 */
	private serialsChosenBeside(
		capture: Capture,
		captures: Capture[],
	): Set<number> {
		const ownChannels = this.channelInputs.filter((streamIds) =>
			streamIds.includes(capture.streamId),
		);
		const isBeside = (other: Capture) =>
			ownChannels.length === 0 ||
			ownChannels.some((streamIds) => streamIds.includes(other.streamId));
		return new Set(
			captures.flatMap((other) =>
				other.boundSerial !== null && isBeside(other)
					? [other.boundSerial]
					: [],
			),
		);
	}

	/**
	 * A stream from an app's child processes only matches through the app's pid,
	 * so a restarted app has to be looked up again. Nothing else will on a CLI
	 * host, where no one asks for the input list.
	 */
	private async checkForRestartedApps(
		captures: Capture[],
		streams: AudioTarget[],
		belongsTo: BelongsTo,
	): Promise<void> {
		const isAppSilent = ({ app }: Capture) =>
			app !== null && !streams.some((stream) => belongsTo(stream, app));
		const isDue = Date.now() - this.lastRestartCheckAtMs >= RESTART_CHECK_MS;
		if (!isDue || !captures.some(isAppSilent)) return;
		this.lastRestartCheckAtMs = Date.now();
		for (const app of await listRunningApps()) this.followRestartedApp(app);
	}

	/**
	 * A capture follows its app across restarts, but its id is the pid it started
	 * with. A row with the new pid would look unselected and, if picked, record
	 * the same stream a second time. The capture takes the new pid, because a
	 * stream from the app's child processes only matches through it.
	 */
	private followRestartedApp(app: RunningApp): number | null {
		for (const capture of this.captures.values()) {
			if (!isRestartOf(app, capture.app)) continue;
			capture.app = app;
			return capture.id;
		}
		return null;
	}

	private noteFailedLook(): void {
		this.failedLooks++;
		if (this.failedLooks !== FAILED_LOOKS_TO_REPORT) return;
		const message =
			"PipeWire isn't responding, so no audio can be captured until it's back.";
		console.warn(`[linux] ${message}`);
		// Once it has answered, captures resume when it returns. An error would end a
		// CLI host that could have waited.
		if (!this.hasSeenAudioGraph) this.options.onError(message);
	}
}
