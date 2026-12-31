import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import {
	type RecorderInstruction,
	type RecorderRequest,
	recorderInstruction,
	recorderRequest,
	type WindowInfo,
} from "../../shared/recorder-messages";
import {
	AudioFrameAssembler,
	CHANNELS,
	frameHasSound,
	SAMPLE_RATE,
} from "./linux-audio-frames";
import {
	createAppBinaryLookup,
	createParentLookup,
	listRunningApps,
	loadAncestry,
	loadDesktopApps,
	type RunningApp,
	withProcessNames,
} from "./linuxApps";
import { audioInputUrl } from "./loopback";
import {
	type AudioGraph,
	type AudioTarget,
	checkPipeWireTools,
	dumpAppStreams,
	dumpAudioGraph,
	MINIMUM_PIPEWIRE_VERSION,
	recorderOutputArgs,
	SYSTEM_AUDIO_NAME,
	SYSTEM_AUDIO_TITLE,
	streamBelongsToApp,
} from "./pipewire";
import { HELPER_REPLACED_CLOSE_CODE } from "./server/helper-connection";

/**
 * Every input is identified by one u32, since that is all the frame header
 * carries. Three kinds share that space, so they are namespaced:
 *
 *   0xFFFFFFFF            system audio
 *   high bit set          one PipeWire stream (serial in the low 31 bits)
 *   otherwise             a whole app (its pid; Linux pids stay under 2^22)
 *
 * Pids and serials are both small integers and would otherwise collide.
 */
export const SYSTEM_AUDIO_ID = 0xffffffff;
const STREAM_ID_FLAG = 0x80000000;
/** Leaves 0x7FFFFFFF unusable, so a serial can never encode to SYSTEM_AUDIO_ID. */
export const MAX_STREAM_SERIAL = 0x7ffffffe;

export function encodeStreamId(serial: number): number {
	// >>> 0 keeps the result an unsigned u32; bitwise ops in JS are signed.
	return (STREAM_ID_FLAG | serial) >>> 0;
}

export function decodeInput(
	id: number,
):
	| { kind: "system" }
	| { kind: "stream"; serial: number }
	| { kind: "app"; pid: number } {
	if (id === SYSTEM_AUDIO_ID) return { kind: "system" };
	if ((id & STREAM_ID_FLAG) !== 0) {
		return { kind: "stream", serial: (id & ~STREAM_ID_FLAG) >>> 0 };
	}
	return { kind: "app", pid: id };
}

// One failed dump is usually PipeWire restarting, so captures wait it out.
const FAILED_DUMPS_TO_REPORT = 5;
const RECONNECT_DELAY_MS = 2_000;
const RESTART_CHECK_MS = 5_000;
/** How often an armed capture looks for its app's stream to appear. */
const ATTACH_POLL_MS = 1_500;
const SILENT_STREAM_MS = 3000;
const PLAYED_STREAM_PATIENCE_MS = 30_000;
/** Title shown for an app entry; stable, since the UI matches inputs by label. */
const APP_AUDIO_TITLE = "Application stream";
/**
 * A player that closes its stream between tracks comes back on a new one, and all
 * it plays before the next look is lost, so look often for a while once audio stops.
 */
const QUICK_ATTACH_POLL_MS = 250;
const QUICK_ATTACH_WINDOW_MS = 30_000;

export interface LinuxHelperEvents {
	started: [];
	stopped: [];
	error: [message: string];
}

/**
 * A stream moved to an output with a different channel count keeps its serial,
 * but its links to the recorder go and nothing restores them, so the recorder
 * falls quiet. A paused stream may look the same, and a new recorder does it no harm.
 */
const RECORDER_QUIET_MS = 2_000;

type Capture = {
	/** Frame id and windowID, namespaced per decodeInput. */
	id: number;
	streamId: string;
	label: string;
	/** Whether the current recorder has received anything yet. */
	recorderHasReceived: boolean;
	/** Set for app captures, which follow the app across its streams. */
	app: RunningApp | null;
	/** Set for stream captures, which are bound to this one serial. */
	boundSerial: number | null;
	child: ChildProcess | null;
	lastRecordedAtMs: number;
	frames: AudioFrameAssembler;
	stopping: boolean;
	lastSoundAtMs: number;
	/** Whether the current recorder has heard anything yet. */
	hasPlayedSound: boolean;
	/** The stream the capture last heard sound on. */
	playedSerial: number | null;
	/** Whether that stream has been seen paused since it last played. */
	playedStreamWasPaused: boolean;
	/** The app's streams at the last look, to notice the ones it opens. */
	seenSerials: Set<number>;
	/** Serial currently being recorded, to detect the app moving to a new stream. */
	serial: number | null;
	/** Recorders that failed in a row without producing any audio. */
	failedRecorders?: number;
};

type CaptureTarget = Pick<Capture, "label" | "app" | "boundSerial">;

type InputRow = { id: number; appName: string; title: string; icon?: string };

type BelongsTo = (stream: AudioTarget, app: RunningApp) => boolean;

// Many apps run through these, so their binary doesn't identify any one app.
const SHARED_RUNTIME =
	/^(python[\d.]*|pypy[\d.]*|node|nodejs|deno|bun|ruby[\d.]*|perl[\d.]*|php[\d.]*|lua[\d.]*|java|mono|gjs|sh|bash|dash|zsh|env|electron[\d.]*|wine[\w.-]*|bwrap|flatpak-spawn)$/;

/** Ancestry claims a launcher's children, unless a child is an installed app itself. */
async function loadOwnership(streams: AudioTarget[]): Promise<BelongsTo> {
	// A launcher's child is known by the app it shows as in the list, so a
	// Flatpak, AppImage or game script it started is that app's, whatever its
	// executable is called.
	const processes = createAppBinaryLookup();
	const [isDescendant, desktopApps] = await Promise.all([
		loadAncestry(
			streamPids(streams),
			createParentLookup(),
			undefined,
			processes.binaryOf,
		),
		loadDesktopApps(),
	]);
	const installedBinaries = new Set(
		[...withProcessNames(desktopApps).keys(), ...processes.appBinaries].filter(
			(binary) => !SHARED_RUNTIME.test(binary),
		),
	);
	return (stream, app) =>
		streamBelongsToApp(stream, app, isDescendant, installedBinaries);
}

function streamPids(streams: AudioTarget[]): number[] {
	return streams.flatMap(({ pid }) => (pid === null ? [] : [pid]));
}

function ownerOfStream(
	stream: AudioTarget,
	apps: RunningApp[],
	belongsTo: BelongsTo,
): RunningApp | undefined {
	return apps.find((app) => belongsTo(stream, app));
}

function findCaptureSerial(
	capture: Capture,
	{ system, streams }: AudioGraph,
	belongsTo: BelongsTo,
	chosenStreams: ReadonlySet<number>,
): number | null {
	if (capture.id === SYSTEM_AUDIO_ID) return system?.serial ?? null;
	if (capture.boundSerial !== null) {
		// Bound to one stream: it's valid only while that exact serial lives.
		// Serials are never reused, so it can never come back.
		const isStillPlaying = streams.some(
			(s) => s.serial === capture.boundSerial,
		);
		return isStillPlaying ? capture.boundSerial : null;
	}
	const app = capture.app;
	if (!app) return null;
	// A stream chosen as an input of its own is already recorded, and a second
	// recorder would mix it with itself a few milliseconds apart.
	const isLeftToTheApp = (stream: AudioTarget) =>
		!chosenStreams.has(stream.serial) && belongsTo(stream, app);
	return activeStreamSerial(capture, streams.filter(isLeftToTheApp));
}

/**
 * An app can hold several streams, and only some have sound: an idle browser tab
 * keeps a silent one open. Recording only one, try the next when it stays silent.
 */
function activeStreamSerial(
	capture: Capture,
	matches: AudioTarget[],
): number | null {
	const opened = streamsOpenedSinceLastLook(capture, matches);
	if (matches.length === 0) return null;
	const resumed = resumedPlayedStream(capture, matches);
	if (resumed) return resumed.serial;
	const current = matches.findIndex((s) => s.serial === capture.serial);
	// A player that opens a stream per track closes the one that played; the
	// next track is on the stream it opens, not on an idle one it already had.
	const isHearingCurrent = current !== -1 && capture.hasPlayedSound;
	if (opened.length > 0 && !isHearingCurrent) return opened[0].serial;
	if (current === -1) return matches[0].serial;
	// A stream that has played may just be between songs, and moving off it loses
	// the start of the next one.
	const patienceMs = capture.hasPlayedSound
		? PLAYED_STREAM_PATIENCE_MS
		: SILENT_STREAM_MS;
	const isSilent = Date.now() - capture.lastSoundAtMs >= patienceMs;
	if (!isSilent) return matches[current].serial;
	return matches[(current + 1) % matches.length].serial;
}

function streamsOpenedSinceLastLook(
	capture: Capture,
	matches: AudioTarget[],
): AudioTarget[] {
	const opened = matches.filter((s) => !capture.seenSerials.has(s.serial));
	capture.seenSerials = new Set(matches.map((s) => s.serial));
	return opened;
}

/**
 * A paused player's stream sends nothing, so after a long pause the capture tries
 * the app's other streams, and the music would be lost while it does. When the
 * paused stream plays again, go straight back to it.
 */
function resumedPlayedStream(
	capture: Capture,
	matches: AudioTarget[],
): AudioTarget | undefined {
	const played = matches.find((s) => s.serial === capture.playedSerial);
	if (!played) return undefined;
	if (played.paused) {
		capture.playedStreamWasPaused = true;
		return undefined;
	}
	const hasResumed = capture.playedStreamWasPaused;
	capture.playedStreamWasPaused = false;
	return hasResumed ? played : undefined;
}

const APPIMAGE_FILE = /\.appimage$/i;

/**
 * Whether a running app is the one a capture followed before it restarted. The
 * list shows one row per name, but programs can share one, as GNOME Terminal and
 * Ptyxis do, and apps started by a generic script, such as every GOG game's
 * start.sh, share a binary, so both must match. An AppImage's binary is its
 * image's file name, which an update can change along with the version.
 */
function isRestartOf(app: RunningApp, captured: RunningApp | null): boolean {
	if (captured?.name !== app.name) return false;
	const areBothAppImages = [captured.binary, app.binary].every((binary) =>
		APPIMAGE_FILE.test(binary),
	);
	return captured.binary === app.binary || areBothAppImages;
}

/**
 * Once an app has played, a recorder on another of its streams is only looking
 * for sound. Its silence would bring a paused app back into a mixed channel for
 * a few seconds at a time, and the other inputs' level would fall and rise with it.
 */
function isLookingForSound(capture: Capture): boolean {
	return (
		capture.playedSerial !== null && capture.serial !== capture.playedSerial
	);
}

function parseMessage(raw: string): Record<string, unknown> | null {
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

type PendingStart = { isCancelled: boolean; finished: Promise<string> };

/**
 * Linux counterpart to SwiftHelperManager. Rather than a separate binary, this
 * runs in-process and connects to the audio server as a WebSocket client,
 * speaking the same protocol the Swift helper does, so server.ts is unchanged.
 *
 * Audio comes from `pw-record --target <object.serial>`, which links directly to
 * one app's output stream without rerouting it — the app keeps playing to the
 * user's speakers while we capture.
 *
 * A capture follows an *app*, not a stream. PipeWire only creates a stream node
 * while an app is actually playing, so a selected app may have nothing to
 * record yet; the capture stays armed and attaches whenever the app starts, and
 * survives it pausing (Spotify between tracks) without dropping the stream.
 */
export class LinuxHelperManager extends EventEmitter<LinuxHelperEvents> {
	private serverPort: number;
	private controlToken: string;
	private ws: WebSocket | null = null;
	private captures = new Map<string, Capture>();
	/** Stream ids whose capture is mid-startup, reserved before the first await. */
	private readonly starting = new Map<string, PendingStart>();
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private restartCheckAtMs = 0;
	private pollTimer: ReturnType<typeof setInterval> | null = null;
	private failedDumps = 0;
	private pipeWireHasAnswered = false;
	private poll: Promise<void> | null = null;
	private lastPollAtMs = 0;
	private stopped = false;
	private wasReplaced = false;
	private toolsAvailable = false;
	private recorderOutput = ["--raw", "-"];
	private captureGeneration = 0;
	/** Each channel's input stream ids, as the host last reported them. */
	private channelInputs: string[][] = [];
	/**
	 * connect() awaits the tools check before assigning `ws`, so without this
	 * flag two calls arriving in that window would each open a socket, and every
	 * capture would run twice.
	 */
	private connecting = false;

	constructor({
		serverPort,
		controlToken,
	}: {
		serverPort: number;
		controlToken: string;
	}) {
		super();
		this.serverPort = serverPort;
		this.controlToken = controlToken;
	}

	get isRunning(): boolean {
		return (
			this.wasReplaced ||
			this.connecting ||
			this.reconnectTimer !== null ||
			(this.ws !== null &&
				(this.ws.readyState === WebSocket.OPEN ||
					this.ws.readyState === WebSocket.CONNECTING))
		);
	}

	start(): boolean {
		if (this.isRunning) return true;
		this.stopped = false;
		this.connecting = true;
		void this.connect().finally(() => {
			this.connecting = false;
		});
		return true;
	}

	stop(): void {
		this.wasReplaced = false;
		this.stopped = true;
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		this.releaseCaptures();
		if (this.ws) {
			this.ws.removeAllListeners();
			// Closing mid-handshake emits an error, which is fatal with no listener.
			this.ws.on("error", () => undefined);
			this.ws.close();
			this.ws = null;
		}
		this.emit("stopped");
	}

	private async connect(): Promise<void> {
		if (this.stopped) return;
		if (!(await this.ensurePipeWireTools())) return;
		if (this.stopped) return;

		const url = audioInputUrl(this.serverPort, this.controlToken);
		console.log("[linux] connecting to audio server");
		const ws = new WebSocket(url);
		this.ws = ws;

		ws.on("open", () => {
			console.log("[linux] connected to audio server");
			this.emit("started");
		});

		ws.on("message", (data) => {
			void this.handleMessage(data.toString());
		});

		ws.on("error", (err) => {
			console.warn("[linux] socket error:", err.message);
		});

		ws.on("close", (code) => {
			if (this.ws !== ws) return;
			this.ws = null;
			if (this.stopped) return;
			this.releaseCaptures();
			// Reconnecting would displace the helper that replaced this one, and each
			// would keep replacing the other.
			if (code === HELPER_REPLACED_CLOSE_CODE) {
				console.log("[linux] replaced by a newer helper");
				this.wasReplaced = true;
				return;
			}
			console.log("[linux] disconnected, reconnecting shortly");
			this.scheduleReconnect();
		});
	}

	private async ensurePipeWireTools(): Promise<boolean> {
		if (this.toolsAvailable) return true;
		const { ok, missing } = await checkPipeWireTools();
		if (!ok) {
			const msg =
				`Missing PipeWire tools: ${missing.join(", ")}. ` +
				"Install the pipewire-utils (or pipewire-bin) package to capture audio.";
			console.error(`[linux] ${msg}`);
			this.emit("error", msg);
			return false;
		}
		const recorderOutput = await recorderOutputArgs();
		if (!recorderOutput) {
			const msg = `Capturing audio needs PipeWire ${MINIMUM_PIPEWIRE_VERSION} or newer.`;
			console.error(`[linux] ${msg}`);
			this.emit("error", msg);
			return false;
		}
		this.recorderOutput = recorderOutput;
		this.toolsAvailable = true;
		return true;
	}

	private scheduleReconnect(): void {
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			this.connecting = true;
			void this.connect().finally(() => {
				this.connecting = false;
			});
		}, RECONNECT_DELAY_MS);
	}

	private releaseCaptures(): void {
		this.captureGeneration += 1;
		this.stopAllCaptures();
	}

	private stopAllCaptures(): void {
		for (const streamId of [...this.captures.keys()]) {
			this.stopCapture(streamId);
		}
	}

	private send(msg: unknown): void {
		if (this.ws?.readyState === WebSocket.OPEN) {
			this.ws.send(JSON.stringify(msg));
		}
	}

	/**
	 * The UI's input list: system audio, every running app, and individual
	 * streams where they carry information the app row doesn't.
	 *
	 * Linux has no per-window audio — PipeWire scopes audio to a stream, and
	 * nothing on a stream references a window. A stream is the nearest thing:
	 * browsers open one per playing tab, so splitting by stream splits by tab.
	 */
	private async listInputs(): Promise<InputRow[]> {
		const [apps, { system, streams }] = await Promise.all([
			listRunningApps(),
			dumpAudioGraph(),
		]);
		const belongsTo = await loadOwnership(streams);

		const ownerOf = new Map<number, RunningApp>();
		for (const stream of streams) {
			const owner = ownerOfStream(stream, apps, belongsTo);
			if (owner) ownerOf.set(stream.serial, owner);
		}

		const streamsPerApp = new Map<number, number>();
		for (const owner of ownerOf.values()) {
			streamsPerApp.set(owner.pid, (streamsPerApp.get(owner.pid) ?? 0) + 1);
		}
		const isOnlyStreamOfItsApp = (owner: RunningApp | undefined) =>
			owner !== undefined && (streamsPerApp.get(owner.pid) ?? 0) < 2;

		const systemRows: InputRow[] = system
			? [
					{
						id: SYSTEM_AUDIO_ID,
						appName: SYSTEM_AUDIO_NAME,
						title: SYSTEM_AUDIO_TITLE,
					},
				]
			: [];
		const appRows: InputRow[] = apps.map((app) => ({
			id: this.followRestartedApp(app) ?? app.pid,
			appName: app.name,
			title: APP_AUDIO_TITLE,
			icon: app.icon,
		}));
		const streamRows: InputRow[] = streams
			.filter((stream) => stream.serial <= MAX_STREAM_SERIAL)
			// With one stream, a per-stream row would just duplicate the app row.
			.filter((stream) => !isOnlyStreamOfItsApp(ownerOf.get(stream.serial)))
			.map((stream) => {
				const owner = ownerOf.get(stream.serial);
				return {
					id: encodeStreamId(stream.serial),
					// Orphans, programs with no .desktop entry and no listed app above
					// them, have no app row, so this is their only way to appear.
					appName: owner?.name ?? stream.appName,
					title: stream.title,
					icon: owner?.icon,
				};
			});

		return [...systemRows, ...appRows, ...streamRows];
	}

	/**
	 * A capture follows its app across restarts, but its id is the pid it started
	 * with. A row with the new pid would look unselected and, if picked, record
	 * the same stream a second time. The capture takes the new pid, because a
	 * stream from the app's child processes only matches through it.
	 */
	private followRestartedApp(app: RunningApp): number | null {
		for (const capture of this.captures.values()) {
			if (isRestartOf(app, capture.app)) {
				capture.app = app;
				return capture.id;
			}
		}
		return null;
	}

	/**
	 * A stream from an app's child processes only matches through the app's pid,
	 * so a restarted app has to be looked up again. Nothing else will on a CLI
	 * host, where no one asks for the input list.
	 */
	private async findRestartedApps(
		captures: Capture[],
		streams: AudioTarget[],
		belongsTo: BelongsTo,
	): Promise<void> {
		const isAppSilent = ({ app }: Capture) =>
			app !== null && !streams.some((stream) => belongsTo(stream, app));
		const isDue = Date.now() - this.restartCheckAtMs >= RESTART_CHECK_MS;
		if (!isDue || !captures.some(isAppSilent)) return;
		this.restartCheckAtMs = Date.now();
		for (const app of await listRunningApps()) this.followRestartedApp(app);
	}

	private async handleMessage(raw: string): Promise<void> {
		const message = parseMessage(raw);
		const instruction = recorderInstruction.safeParse(message).data;
		if (instruction) return this.follow(instruction);
		const request = recorderRequest.safeParse(message).data;
		if (request) await this.answer(request, message?.requestId);
	}

	private async follow(instruction: RecorderInstruction): Promise<void> {
		if (instruction.type === "stop_capture") {
			this.stopRequestedCapture(instruction.streamId);
			return;
		}
		this.channelInputs = instruction.channels;
		if (this.captures.size > 0) await this.pollCaptures();
	}

	private async answer(
		request: RecorderRequest,
		requestId: unknown,
	): Promise<void> {
		try {
			const answer = await this.carryOut(request);
			this.send({ type: "answer", requestId, ...answer });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[linux] ${request.type} failed: ${message}`);
			this.send({
				type: "answer",
				requestId,
				code: "capture_failed",
				error: message,
			});
		}
	}

	/**
	 * Linux has no per-window audio: PipeWire scopes audio to a stream, not
	 * a window. But the host UI builds its input picker solely from this
	 * list, so each capturable input is surfaced as a "window" — otherwise
	 * nothing is selectable at all.
	 */
	private async carryOut(request: RecorderRequest): Promise<object> {
		if (request.type === "list_windows")
			return { windows: await this.listWindows() };
		if (request.type === "start_capture" && request.source.kind === "window") {
			const { windowID, ownerAppName } = request.source;
			return { streamId: await this.startCapture(windowID, ownerAppName) };
		}
		throw new Error("Linux can only capture apps and system audio.");
	}

	private async listWindows(): Promise<WindowInfo[]> {
		const inputs = await this.listInputs();
		return inputs.map((input) => ({
			windowID: input.id,
			title: input.title,
			ownerPID: input.id,
			ownerAppName: input.appName,
			icon: input.icon,
		}));
	}

	private stopRequestedCapture(streamId: string): void {
		const start = this.starting.get(streamId);
		if (start) start.isCancelled = true;
		this.stopCapture(streamId);
	}

	private startCapture(id: number, name: string): Promise<string> {
		const streamId = `window_${id}`;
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
		// stopCapture could ever kill.
		const start: PendingStart = {
			isCancelled: false,
			finished: Promise.resolve(streamId),
		};
		this.starting.set(streamId, start);
		start.finished = this.openCapture(id, name, start);
		return start.finished;
	}

	private async openCapture(
		id: number,
		name: string,
		start: PendingStart,
	): Promise<string> {
		const capture = await this.registerWhenResolved(id, name, start);
		await this.pollCaptures();
		if (!capture.stopping) {
			console.log(
				`[linux] capturing ${capture.label} as ${capture.streamId}` +
					(capture.child ? "" : " (waiting for audio)"),
			);
		}
		return capture.streamId;
	}

	private async registerWhenResolved(
		id: number,
		name: string,
		start: PendingStart,
	): Promise<Capture> {
		const streamId = `window_${id}`;
		const generation = this.captureGeneration;
		try {
			const target = await this.resolveCaptureTarget(id, name);
			const isCancelled =
				this.stopped ||
				start.isCancelled ||
				generation !== this.captureGeneration;
			if (isCancelled)
				throw new Error("The capture was stopped before it started.");
			return this.registerCapture(id, streamId, target);
		} finally {
			this.starting.delete(streamId);
		}
	}

	private async resolveCaptureTarget(
		id: number,
		name: string,
	): Promise<CaptureTarget> {
		const input = decodeInput(id);
		if (input.kind === "system") {
			return {
				label: `${SYSTEM_AUDIO_NAME} - ${SYSTEM_AUDIO_TITLE}`,
				app: null,
				boundSerial: null,
			};
		}
		if (input.kind === "app") {
			const apps = await listRunningApps();
			// The list can still show a restarted app under its old pid.
			const app =
				apps.find((a) => a.pid === input.pid) ??
				apps.find((a) => a.name === name);
			if (!app) throw new Error(`${name} is no longer running.`);
			return {
				label: `${app.name} - ${APP_AUDIO_TITLE}`,
				app,
				boundSerial: null,
			};
		}
		// A stream row is bound to one stream, which only exists while it
		// plays — so unlike an app, it can't be armed ahead of time.
		const streams = await dumpAppStreams();
		const target = streams.find((s) => s.serial === input.serial);
		if (!target) throw new Error(`${name} is no longer playing audio.`);
		return {
			label: `${name} - ${target.title}`,
			app: null,
			boundSerial: target.serial,
		};
	}

	private registerCapture(
		id: number,
		streamId: string,
		target: CaptureTarget,
	): Capture {
		const capture: Capture = {
			...target,
			recorderHasReceived: false,
			id,
			streamId,
			lastRecordedAtMs: Date.now(),
			child: null,
			frames: new AudioFrameAssembler(id, (frame) => {
				if (frameHasSound(frame)) {
					capture.lastSoundAtMs = Date.now();
					capture.hasPlayedSound = true;
					if (capture.playedSerial !== capture.serial) {
						capture.playedSerial = capture.serial;
						capture.playedStreamWasPaused = false;
					}
				} else if (isLookingForSound(capture)) {
					return;
				}
				this.sendFrame(frame);
			}),
			stopping: false,
			serial: null,
			lastSoundAtMs: Date.now(),
			hasPlayedSound: false,
			playedSerial: null,
			playedStreamWasPaused: false,
			seenSerials: new Set(),
		};
		this.captures.set(streamId, capture);
		this.pollTimer ??= setInterval(() => {
			if (this.isPollDue()) void this.pollCaptures();
		}, QUICK_ATTACH_POLL_MS);

		// Register up front so the input shows in the channel immediately, even
		// if the app is silent right now and there is nothing to record yet.
		this.send({
			type: "register_stream",
			streamId,
			appName: capture.label,
			appPid: id,
		});
		return capture;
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
	private isPollDue(): boolean {
		const now = Date.now();
		const isWaitingBriefly = (capture: Capture) => {
			const quietForMs = now - capture.lastRecordedAtMs;
			return (
				quietForMs >= QUICK_ATTACH_POLL_MS &&
				quietForMs < QUICK_ATTACH_WINDOW_MS
			);
		};
		return (
			now - this.lastPollAtMs >= ATTACH_POLL_MS ||
			[...this.captures.values()].some(isWaitingBriefly)
		);
	}

	private pollCaptures(): Promise<void> {
		this.lastPollAtMs = Date.now();
		this.poll ??= this.retargetAll().finally(() => {
			this.poll = null;
		});
		return this.poll;
	}

	private async retargetAll(): Promise<void> {
		const graph = await dumpAudioGraph();
		if (graph.unavailable) {
			this.noteFailedDump();
			return;
		}
		this.failedDumps = 0;
		this.pipeWireHasAnswered = true;
		const captures = [...this.captures.values()];
		const followsAnApp = captures.some((capture) => capture.app !== null);
		const belongsTo = followsAnApp
			? await loadOwnership(graph.streams)
			: () => false;
		await this.findRestartedApps(captures, graph.streams, belongsTo);
		for (const capture of captures) {
			const chosenStreams = this.streamsChosenBeside(capture, captures);
			const serial = findCaptureSerial(
				capture,
				graph,
				belongsTo,
				chosenStreams,
			);
			const isQuietOnSameStream =
				this.hasRecorderGoneQuiet(capture) && serial === capture.serial;
			if (isQuietOnSameStream && serial !== null) {
				this.replaceRecorder(capture, serial);
			}
			this.retarget(capture, serial);
		}
	}

	/**
	 * Streams chosen as inputs of their own in a channel this capture is in.
	 * Other channels have other listeners, who hear such a stream only once.
	 * Until the host places a new capture, every chosen stream counts.
	 */
	private streamsChosenBeside(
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

	private noteFailedDump(): void {
		this.failedDumps++;
		if (this.failedDumps !== FAILED_DUMPS_TO_REPORT) return;
		const message =
			"PipeWire isn't responding, so no audio can be captured until it's back.";
		console.warn(`[linux] ${message}`);
		// Once it has answered, captures resume when it returns. An error would end a
		// CLI host that could have waited.
		if (!this.pipeWireHasAnswered) this.emit("error", message);
	}

	private retarget(capture: Capture, serial: number | null): void {
		if (capture.stopping) return;

		const wasRecording = capture.child !== null;
		if (wasRecording) {
			if (serial === capture.serial) return; // still on the right stream
			this.detachRecorder(capture); // stream ended or moved
		}

		if (serial === null) {
			// A stream capture's target can never return, so end it rather than
			// leave a dead input registered. An app capture keeps waiting — the app
			// is still running and may play again.
			if (capture.boundSerial !== null) {
				console.log(`[linux] ${capture.label}: stream ended`);
				this.stopCapture(capture.streamId);
			} else if (wasRecording) {
				console.log(`[linux] ${capture.label}: audio stopped, waiting`);
			}
			return;
		}
		this.spawnRecorder(capture, serial);
	}

	private hasRecorderGoneQuiet(capture: Capture): boolean {
		return (
			capture.recorderHasReceived &&
			Date.now() - capture.lastRecordedAtMs >= RECORDER_QUIET_MS
		);
	}

	/**
	 * The stream is the same one, so a pause after it played is still a pause
	 * between songs, not a reason to move to another of the app's streams.
	 */
	private replaceRecorder(capture: Capture, serial: number): void {
		const { lastSoundAtMs, hasPlayedSound } = capture;
		this.detachRecorder(capture);
		this.spawnRecorder(capture, serial);
		capture.lastSoundAtMs = lastSoundAtMs;
		capture.hasPlayedSound = hasPlayedSound;
	}

	/** Tears down the recorder without disturbing the capture's registration. */
	private detachRecorder(capture: Capture): void {
		const child = capture.child;
		if (!child) return;
		// Drop listeners first: this is a deliberate teardown, so the exit handler
		// must not race us and clobber a recorder we are about to spawn.
		child.stdout?.removeAllListeners();
		child.stderr?.removeAllListeners();
		child.removeAllListeners("exit");
		child.removeAllListeners("error");
		child.kill("SIGTERM");
		capture.child = null;
		capture.serial = null;
		capture.frames.reset();
	}

	private spawnRecorder(capture: Capture, serial: number): void {
		const child = spawn(
			"pw-record",
			[
				"--target",
				String(serial),
				// WirePlumber otherwise relinks a recorder whose target has gone to the
				// default source, which is the host's microphone, and it goes out to
				// every listener until the next poll notices. WirePlumber 0.4
				// (Ubuntu 24.04, Debian 12) ignores node.dont-fallback and only
				// honours node.dont-reconnect.
				"--properties",
				"{ node.dont-fallback = true node.dont-reconnect = true node.linger = true }",
				"--rate",
				String(SAMPLE_RATE),
				"--channels",
				String(CHANNELS),
				"--format",
				"f32",
				"--latency",
				"20ms",
				...this.recorderOutput,
			],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);

		capture.child = child;
		capture.recorderHasReceived = false;
		capture.serial = serial;
		capture.lastSoundAtMs = Date.now();
		capture.hasPlayedSound = false;
		capture.frames.reset();
		console.log(`[linux] ${capture.label}: recording serial ${serial}`);

		child.stdout?.on("data", (chunk: Buffer) => {
			capture.failedRecorders = 0;
			capture.frames.push(chunk);
			capture.recorderHasReceived = true;
			capture.lastRecordedAtMs = Date.now();
		});

		child.stderr?.on("data", (d) => {
			process.stderr.write(`[pw-record:${serial}] ${d.toString()}`);
		});

		child.on("error", (err) => {
			console.error(
				`[linux] pw-record failed for ${capture.label}:`,
				err.message,
			);
			this.emit("error", `Failed to capture ${capture.label}: ${err.message}`);
			if (capture.child === child) {
				capture.child = null;
				capture.serial = null;
			}
		});

		// The app stopping playback ends the stream and so exits pw-record. That's
		// expected, not an error: stay registered and let the watch timer
		// re-attach when it plays again.
		child.on("exit", (code) => {
			if (capture.child === child) {
				capture.child = null;
				capture.serial = null;
				capture.frames.reset();
			}
			if (code) this.reportRecorderFailure(capture, code);
			if (!capture.stopping) {
				console.log(
					`[linux] ${capture.label}: stream ended, waiting for audio`,
				);
			}
		});
	}

	/**
	 * One failure is normal when PipeWire restarts, and the poll recovers from it.
	 * A second in a row with no audio between is real, and one message covers the
	 * run of retries that follows.
	 */
	private reportRecorderFailure(capture: Capture, exitCode: number): void {
		capture.failedRecorders = (capture.failedRecorders ?? 0) + 1;
		if (capture.failedRecorders !== 2) return;
		const message = `Could not record ${capture.label}: pw-record exited with code ${exitCode}.`;
		console.warn(`[linux] ${message}`);
		this.emit("error", message);
	}

	private sendFrame(frame: Buffer): void {
		if (this.ws?.readyState === WebSocket.OPEN) {
			this.ws.send(frame);
		}
	}

	private stopCapture(streamId: string): void {
		const capture = this.captures.get(streamId);
		if (!capture) return;
		capture.stopping = true;
		this.detachRecorder(capture);
		this.captures.delete(streamId);
		if (this.captures.size === 0 && this.pollTimer) {
			clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
		this.send({ type: "stop_stream", streamId });
		console.log(`[linux] stopped capture ${streamId}`);
	}
}
