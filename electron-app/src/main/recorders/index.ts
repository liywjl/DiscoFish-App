import type { CaptureBackend, CaptureBackendOptions } from "./backend";
import { LinuxCaptureBackend } from "./linux";
import { MacCaptureBackend } from "./mac";
import { WindowsCaptureBackend } from "./windows";

export type {
	CaptureBackend,
	CaptureBackendOptions,
} from "./backend";

export function createCaptureBackend(
	options: CaptureBackendOptions,
	platform: NodeJS.Platform = process.platform,
): CaptureBackend {
	if (platform === "darwin") return new MacCaptureBackend(options);
	if (platform === "linux") return new LinuxCaptureBackend(options);
	if (platform === "win32") return new WindowsCaptureBackend();
	throw new Error(`Audio capture is not supported on ${platform}.`);
}
