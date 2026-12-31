import type { ChannelInput } from "../../../../shared/channel-input";
import type { AudioInputDevice } from "../../../../shared/recorder-messages";
import type { AppOption } from "../../channels/channel-types";
import { useSystemInfo } from "../../requests/useSystemInfo";
import { DeviceCaptureSettings } from "./DeviceCaptureSettings";
import { PipeWireInputNote } from "./PipeWireInputNote";

export interface AppAudioSettingsProps {
	app: AppOption;
	input?: ChannelInput;
	onSetInputDevice: (
		device: AudioInputDevice | null,
		firstChannel: number,
	) => Promise<void>;
}

export function AppAudioSettings(props: AppAudioSettingsProps) {
	const platform = useSystemInfo()?.platform;
	if (platform === "linux") return <PipeWireInputNote name={props.app.name} />;
	// Windows captures one system audio mix, with no devices to route.
	if (platform === "win32") return null;
	return <DeviceCaptureSettings {...props} />;
}
