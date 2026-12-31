import type { CaptureBackendOptions } from "./backend";
import { HelperCaptureBackend } from "./helper-process";
import { LinuxHelperManager } from "./linux/helper";

export class LinuxCaptureBackend extends HelperCaptureBackend<LinuxHelperManager> {
	readonly capabilities = {
		sourceKinds: ["apps"],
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
