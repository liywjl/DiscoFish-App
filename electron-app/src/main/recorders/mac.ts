import type { CaptureBackendOptions } from "./backend";
import { HelperCaptureBackend } from "./helper-process";
import { SwiftHelperManager } from "./swift-recorder";

export class MacCaptureBackend extends HelperCaptureBackend<SwiftHelperManager> {
	readonly capabilities = {
		sourceKinds: ["apps", "microphones", "devices"],
		macosPermissions: true,
		headless: true,
	} as const;

	constructor({
		serverPort,
		controlToken,
		helperPath,
		defaultHelperPath,
	}: CaptureBackendOptions) {
		super(
			new SwiftHelperManager({
				serverPort,
				controlToken,
				helperPath: helperPath ?? defaultHelperPath(),
			}),
		);
		this.helper.on("error", (message) => this.emit("error", message));
		this.helper.on("restart-failed", (message) =>
			this.emit("crashed", message),
		);
		this.helper.on("restarting", (attempt, delayMs) =>
			this.emit("restarting", attempt, delayMs),
		);
	}
}
