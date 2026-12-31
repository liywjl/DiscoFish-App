import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { redactControlToken } from "../../server/http/control-auth";
import { audioInputUrl } from "../../shared/loopback";

const MAX_RESTART_ATTEMPTS = 5;
const BASE_RESTART_DELAY_MS = 500;
const MAX_RESTART_DELAY_MS = 15_000;
/** If the helper runs longer than this, reset the restart counter. */
const HEALTHY_UPTIME_MS = 30_000;

export interface SwiftHelperEvents {
	started: [];
	exited: [code: number | null, signal: string | null];
	restarting: [attempt: number, delayMs: number];
	"restart-failed": [reason: string];
	error: [message: string];
}

export class SwiftHelperManager extends EventEmitter<SwiftHelperEvents> {
	private child: ChildProcess | null = null;
	private serverPort: number;
	private controlToken: string;
	private helperPath: string;
	private restartAttempts = 0;
	private restartTimer: ReturnType<typeof setTimeout> | null = null;
	private lastStartedAt = 0;
	private stopped = false;

	constructor({
		serverPort,
		controlToken,
		helperPath,
	}: {
		serverPort: number;
		controlToken: string;
		helperPath: string;
	}) {
		super();
		this.serverPort = serverPort;
		this.controlToken = controlToken;
		this.helperPath = helperPath;
	}

	get process(): ChildProcess | null {
		return this.child;
	}

	get isRunning(): boolean {
		return (
			this.child !== null && this.child.exitCode === null && !this.child.killed
		);
	}

	start(): boolean {
		// The server wakes the helper on every source list poll, so this also runs
		// during restart backoff, when spawning would leave two helpers running.
		if (this.isRunning || this.restartTimer) return true;
		this.stopped = false;
		return this.spawn();
	}

	stop(): void {
		this.stopped = true;
		if (this.restartTimer) {
			clearTimeout(this.restartTimer);
			this.restartTimer = null;
		}
		if (this.child) {
			this.child.kill();
			this.child = null;
		}
	}

	private spawn(): boolean {
		const helperPath = this.helperPath;

		if (!fs.existsSync(helperPath)) {
			const msg = `Swift helper not found at ${helperPath}`;
			console.warn(`[swift] ${msg}`);
			this.emit("error", msg);
			return false;
		}

		console.log("[swift] using helper at", helperPath);

		let child: ChildProcess;
		try {
			child = spawn(helperPath, [], {
				stdio: ["ignore", "pipe", "pipe"],
				env: {
					...process.env,
					AUDIO_STREAMER_SERVER: audioInputUrl(
						this.serverPort,
						this.controlToken,
					),
				},
			});
		} catch (error) {
			this.emit("error", describeHelperError(error, "start"));
			return false;
		}

		this.child = child;
		let spawned = false;
		child.once("spawn", () => {
			if (this.child !== child || this.stopped) return;
			spawned = true;
			this.lastStartedAt = Date.now();
			this.emit("started");
		});
		child.on("error", (error: NodeJS.ErrnoException) => {
			if (this.child !== child || this.stopped) return;
			if (!spawned) this.child = null;
			this.emit("error", describeHelperError(error, spawned ? "run" : "start"));
		});

		// The helper prints its connect URL, which carries the control token in a
		// query parameter. Redact on this side as well as in the helper itself, so
		// an older or rebuilt-later binary can't put the token in the log either.
		child.stdout?.on("data", (d) => {
			process.stdout.write(`[swift] ${redactControlToken(d.toString())}`);
		});

		child.stderr?.on("data", (d) => {
			process.stderr.write(`[swift:err] ${redactControlToken(d.toString())}`);
		});

		child.on("exit", (code, signal) => {
			// Ignore late events from a stopped/replaced child or a failed spawn.
			if (this.child !== child) return;
			console.log("[swift] exited", code, signal);
			this.child = null;
			this.emit("exited", code, signal);

			if (this.stopped) return;

			// If the helper ran long enough, reset backoff
			if (Date.now() - this.lastStartedAt > HEALTHY_UPTIME_MS) {
				this.restartAttempts = 0;
			}

			if (this.restartAttempts >= MAX_RESTART_ATTEMPTS) {
				const msg = `Swift helper crashed ${MAX_RESTART_ATTEMPTS} times, giving up`;
				console.error(`[swift] ${msg}`);
				this.emit("restart-failed", msg);
				return;
			}

			this.restartAttempts++;
			const delay = Math.min(
				BASE_RESTART_DELAY_MS * 2 ** (this.restartAttempts - 1),
				MAX_RESTART_DELAY_MS,
			);
			console.log(
				`[swift] restarting in ${delay}ms (attempt ${this.restartAttempts}/${MAX_RESTART_ATTEMPTS})`,
			);
			this.emit("restarting", this.restartAttempts, delay);

			this.restartTimer = setTimeout(() => {
				this.restartTimer = null;
				this.spawn();
			}, delay);
		});

		return true;
	}
}

function describeHelperError(error: unknown, action: "start" | "run"): string {
	const code =
		error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
	const detail = redactControlToken(
		error instanceof Error ? error.message : String(error),
	);
	return `Audio capture helper could not ${action} (${code ?? "unknown"}): ${detail}. Check that DiscoFish matches your Mac's processor and that macOS is 13 or later.`;
}

export function resolveSwiftHelperPath({
	appPath,
	resourcesPath = "",
	isPackaged = false,
}: {
	appPath: string;
	resourcesPath?: string;
	isPackaged?: boolean;
}) {
	const packagedPath = path.join(resourcesPath, "AudioCapture");
	const devCandidates = [
		path.join(appPath, "swift-helper", "AudioCapture"),
		path.join(appPath, "..", "swift-helper", "AudioCapture"),
		path.join(appPath, "..", "..", "swift-helper", "AudioCapture"),
		path.join(process.cwd(), "electron-app", "swift-helper", "AudioCapture"),
		path.join(process.cwd(), "swift-helper", "AudioCapture"),
	];

	const candidates = isPackaged ? [packagedPath] : devCandidates;
	return (
		candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]
	);
}
