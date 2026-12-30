import { useSystemInfo } from "../hooks/useSystemInfo";
import { DeviceCaptureSettings } from "./audio-settings/DeviceCaptureSettings";
import { PipeWireInputNote } from "./audio-settings/PipeWireInputNote";
import type { InputAudioSettingsProps } from "./audio-settings/types";

export type { SetInputDevice } from "./audio-settings/types";

export function InputAudioSettings(props: InputAudioSettingsProps) {
	const platform = useSystemInfo()?.platform;
	if (platform === "linux") return <PipeWireInputNote input={props.input} />;
	// Windows captures one system audio mix, with no devices to route.
	if (platform === "win32") return null;
	return <DeviceCaptureSettings {...props} />;
}
