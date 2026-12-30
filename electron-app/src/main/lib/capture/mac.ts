import { EventEmitter } from "node:events";
import { SwiftHelperManager } from "../swiftHelper";
import type {
	CaptureBackend,
	CaptureBackendEvents,
	CaptureBackendOptions,
} from "./backend";

export class MacCaptureBackend
	extends EventEmitter<CaptureBackendEvents>
	implements CaptureBackend
{
	readonly capabilities = {
		sourceKinds: ["windows", "microphones", "devices"],
		macosPermissions: true,
		headless: true,
	} as const;
	private readonly helper: SwiftHelperManager;

	constructor({
		serverPort,
		controlToken,
		helperPath,
		defaultHelperPath,
	}: CaptureBackendOptions) {
		super();
		this.helper = new SwiftHelperManager({
			serverPort,
			controlToken,
			helperPath: helperPath ?? defaultHelperPath(),
		});
		this.helper.on("error", (message) => this.emit("error", message));
		this.helper.on("restart-failed", (message) =>
			this.emit("crashed", message),
		);
		this.helper.on("restarting", (attempt, delayMs) =>
			this.emit("restarting", attempt, delayMs),
		);
	}

	get isRunning(): boolean {
		return this.helper.isRunning;
	}

	start(): boolean {
		return this.helper.start();
	}

	stop(): void {
		this.helper.stop();
	}

	prepareDesktopSession(): void {}
}
