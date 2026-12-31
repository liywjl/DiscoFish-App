import { LinuxHelperManager } from "../linuxHelper";
import type { CaptureBackendOptions } from "./backend";
import { HelperCaptureBackend } from "./helper-process";

export class LinuxCaptureBackend extends HelperCaptureBackend<LinuxHelperManager> {
	readonly capabilities = {
		sourceKinds: ["windows"],
		macosPermissions: false,
		headless: true,
	} as const;

	constructor({ serverPort, controlToken, helperPath }: CaptureBackendOptions) {
		if (helperPath) {
			throw new Error(
				"--helper-path selects the macOS capture executable; omit it on Linux.",
			);
		}
		super(new LinuxHelperManager({ serverPort, controlToken }));
		this.helper.on("error", (message) => this.emit("error", message));
	}
}
