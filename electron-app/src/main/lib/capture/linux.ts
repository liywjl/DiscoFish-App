import { EventEmitter } from "node:events";
import { LinuxHelperManager } from "../linuxHelper";
import type {
	CaptureBackend,
	CaptureBackendEvents,
	CaptureBackendOptions,
} from "./backend";

export class LinuxCaptureBackend
	extends EventEmitter<CaptureBackendEvents>
	implements CaptureBackend
{
	readonly capabilities = {
		sourceKinds: ["windows"],
		macosPermissions: false,
		headless: true,
	} as const;
	private readonly helper: LinuxHelperManager;

	constructor({ serverPort, controlToken, helperPath }: CaptureBackendOptions) {
		super();
		if (helperPath) {
			throw new Error(
				"--helper-path selects the macOS capture executable; omit it on Linux.",
			);
		}
		this.helper = new LinuxHelperManager({ serverPort, controlToken });
		this.helper.on("error", (message) => this.emit("error", message));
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
