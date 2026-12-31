import { listenerDiagnostics } from "../../support-report/diagnostics";
import { RESYNC_FADE_IN_MS, RESYNC_FADE_OUT_MS } from "./drift-controller";

export type AudioOutputMode = "direct" | "media-stream";

const SILENT_GAIN = 0.0001;
const CONTEXT_STATE_CODES: Record<string, number> = {
	running: 1,
	suspended: 2,
	closed: 3,
	interrupted: 4,
};

export interface AudioOutputGraphOptions {
	sampleRate: number;
	volume: number;
	mode: AudioOutputMode;
}

export interface AudioOutputFactories {
	createContext?: (sampleRate: number) => AudioContext;
	createAudioElement?: () => HTMLAudioElement;
	readDeviceRate?: () => number | null;
}

export interface AudioOutputGraph {
	readonly ctx: AudioContext;
	readonly gain: GainNode;
	readonly analyser: AnalyserNode;
	setMode(mode: AudioOutputMode): void;
	resume(): void;
	resumePlayback(): void;
	pausePlayback(): void;
	dipForResync(): number;
	dispose(): void;
}

function createBrowserAudioContext(sampleRate: number): AudioContext {
	const AudioContextConstructor =
		window.AudioContext ||
		(window as unknown as { webkitAudioContext: typeof AudioContext })
			.webkitAudioContext;
	const ctx = new AudioContextConstructor({ sampleRate });
	// Set latencyHint after creation for browsers that support it
	if ("latencyHint" in ctx) {
		(ctx as unknown as { latencyHint: string }).latencyHint = "interactive";
	}
	return ctx;
}

function warnPlayFailure(error: unknown) {
	console.warn("[useAudioPlayer] Audio element play failed:", error);
}

function playAudioElement(audioElement: HTMLAudioElement) {
	audioElement.play().catch(warnPlayFailure);
}

function startAudioElement(audioElement: HTMLAudioElement) {
	const playPromise = audioElement.play();
	if (playPromise === undefined) return;
	playPromise
		.then(() => listenerDiagnostics.record("output.started"))
		.catch((error) => {
			listenerDiagnostics.record("output.play-failed", {
				reason: error?.name === "NotAllowedError" ? 1 : 0,
			});
			warnPlayFailure(error);
		});
}

function recordContextStateChanges(ctx: AudioContext) {
	ctx.onstatechange = () => {
		listenerDiagnostics.record("output.context-state", {
			state: CONTEXT_STATE_CODES[ctx.state] ?? 0,
		});
		console.log("[useAudioPlayer] AudioContext state changed to:", ctx.state);
	};
}

function disconnectQuietly(node: AudioNode) {
	try {
		node.disconnect();
	} catch {
		// Already disconnected.
	}
}

function closeContext(ctx: AudioContext) {
	if (ctx.state === "closed") return;
	ctx.onstatechange = null;
	if (typeof ctx.close !== "function") return;
	void ctx.close().catch(() => {
		// Ignore browser shutdown races.
	});
}

// Chromium's path from a MediaStream to an <audio> element warbles and drops out
// when the output device runs at a different rate from the context: a 1kHz tone
// came out at about 1100Hz with holes of up to 56ms. The direct path is clean, but
// phones need the element to keep playing when the screen locks, including when
// they ask for desktop pages and only their touch points give them away.
export function mediaElementWouldWarble({
	contextRate,
	deviceRate,
	userAgent,
	maxTouchPoints,
}: {
	contextRate: number;
	deviceRate: number | null;
	userAgent: string;
	maxTouchPoints: number;
}): boolean {
	const isPhoneOrTablet =
		/iPhone|iPad|iPod|Android/i.test(userAgent) ||
		(/Macintosh|X11; Linux/.test(userAgent) && maxTouchPoints > 1);
	if (isPhoneOrTablet || deviceRate === null) return false;
	return deviceRate !== contextRate;
}

function readBrowserDeviceRate(): number | null {
	try {
		const probe = new window.AudioContext();
		const { sampleRate } = probe;
		void probe.close();
		return sampleRate;
	} catch {
		return null;
	}
}

export function createAudioOutputGraph(
	{ sampleRate, volume, mode }: AudioOutputGraphOptions,
	{
		createContext = createBrowserAudioContext,
		createAudioElement = () => new Audio(),
		readDeviceRate = readBrowserDeviceRate,
	}: AudioOutputFactories = {},
): AudioOutputGraph {
	const ctx = createContext(sampleRate);

	// Create MediaStreamDestination - this is key for iOS background audio
	// iOS treats audio elements differently and keeps them playing when screen locks
	const mediaDestination = ctx.createMediaStreamDestination();
	const audioElement = createAudioElement();
	// Once nothing is feeding the stream for about 30s, Chromium's route to the element
	// plays what comes next out of tune for about 28s: a 1kHz tone at 900Hz, then 1049Hz.
	const silence = ctx.createConstantSource();
	silence.offset.value = 0;
	silence.connect(mediaDestination);
	silence.start();
	audioElement.srcObject = mediaDestination.stream;
	audioElement.autoplay = true;
	(audioElement as HTMLAudioElement & { playsInline: boolean }).playsInline =
		true; // Important for iOS

	const gain = ctx.createGain();
	gain.gain.value = volume;
	const analyser = ctx.createAnalyser();
	analyser.fftSize = 32;
	let pendingResume: Promise<void> | null = null;

	const avoidsMediaElement = mediaElementWouldWarble({
		contextRate: ctx.sampleRate,
		deviceRate: readDeviceRate(),
		userAgent: navigator.userAgent,
		maxTouchPoints: navigator.maxTouchPoints,
	});

	// Start playing the audio element (required for iOS to start receiving audio)
	if (mode !== "direct" && !avoidsMediaElement) startAudioElement(audioElement);

	let playsDirectly = false;
	let isPaused = false;

	function setMode(nextMode: AudioOutputMode) {
		gain.disconnect();
		gain.connect(analyser);
		playsDirectly = nextMode === "direct" || avoidsMediaElement;
		if (playsDirectly) {
			if (!isPaused) gain.connect(ctx.destination);
			audioElement.pause();
			return;
		}
		gain.connect(mediaDestination);
		if (audioElement.paused && !isPaused) playAudioElement(audioElement);
	}

	function resume() {
		if (ctx.state !== "suspended" || pendingResume) return;
		pendingResume = ctx
			.resume()
			.then(() => console.log("[useAudioPlayer] AudioContext resumed"))
			.catch((error) =>
				console.warn("[useAudioPlayer] AudioContext resume failed:", error),
			)
			.finally(() => {
				pendingResume = null;
			});
	}

	// Soft variant used for resyncs: ramp the master gain down over a short
	// fade, stop sources at the end of the fade, then ramp back up so the
	// rebuild lands as a gentle dip instead of an audible click.
	function dipForResync() {
		const now = ctx.currentTime;
		const fadeOutEnd = now + RESYNC_FADE_OUT_MS / 1000;
		const fadeInEnd = fadeOutEnd + RESYNC_FADE_IN_MS / 1000;
		try {
			gain.gain.cancelScheduledValues(now);
			gain.gain.setValueAtTime(gain.gain.value, now);
			gain.gain.linearRampToValueAtTime(SILENT_GAIN, fadeOutEnd);
			gain.gain.setValueAtTime(SILENT_GAIN, fadeOutEnd);
			gain.gain.linearRampToValueAtTime(volume, fadeInEnd);
		} catch {
			// Automation may fail on a closing context — fall through to stop.
		}
		return fadeOutEnd;
	}

	setMode(mode);
	recordContextStateChanges(ctx);
	console.log("[useAudioPlayer] AudioContext created, state:", ctx.state);

	return {
		ctx,
		gain,
		analyser,
		setMode,
		resume,
		resumePlayback() {
			resume();
			const wasPaused = isPaused;
			isPaused = false;
			if (playsDirectly) {
				if (wasPaused) gain.connect(ctx.destination);
			} else if (audioElement.paused) {
				playAudioElement(audioElement);
			}
		},
		pausePlayback() {
			audioElement.pause();
			// Pausing the element silences its route. Audio already scheduled on the
			// direct route would otherwise play on for over a second.
			if (playsDirectly && !isPaused) gain.disconnect(ctx.destination);
			isPaused = true;
		},
		dipForResync,
		dispose() {
			audioElement.pause();
			audioElement.srcObject = null;
			silence.stop();
			disconnectQuietly(silence);
			disconnectQuietly(gain);
			disconnectQuietly(analyser);
			disconnectQuietly(mediaDestination);
			closeContext(ctx);
		},
	};
}
