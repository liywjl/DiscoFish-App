import { useSystemInfo } from "../requests/useSystemInfo";
import { DeviceCaptureSettings } from "./settings/DeviceCaptureSettings";
import { PipeWireInputNote } from "./settings/PipeWireInputNote";
import type { InputAudioSettingsProps } from "./settings/types";

export type { SetInputDevice } from "./settings/types";

export function InputAudioSettings(props: InputAudioSettingsProps) {
	const platform = useSystemInfo()?.platform;
	if (platform === "linux") return <PipeWireInputNote input={props.input} />;
	// Windows captures one system audio mix, with no devices to route.
	if (platform === "win32") return null;
	return <DeviceCaptureSettings {...props} />;
}
