import { LinuxRecorder } from "./linux/linux-recorder";
import { MacRecorder } from "./mac-recorder";
import type { Recorder, RecorderOptions } from "./recorder";
import { WindowsRecorder } from "./windows-recorder";

export type { Recorder, RecorderOptions } from "./recorder";

export function createRecorder(
	{ helperPath, defaultHelperPath, ...connection }: RecorderOptions,
	platform: NodeJS.Platform = process.platform,
): Recorder {
	if (platform === "darwin")
		return new MacRecorder({
			...connection,
			helperPath: helperPath ?? defaultHelperPath(),
		});
	if (helperPath)
		throw new Error(
			"--helper-path selects the macOS capture executable; omit it elsewhere.",
		);
	if (platform === "linux") return new LinuxRecorder(connection);
	if (platform === "win32") return new WindowsRecorder();
	throw new Error(`Audio capture is not supported on ${platform}.`);
}
