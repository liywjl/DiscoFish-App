import type { ChannelInput } from "../../../../shared/channel-input";
import type { AudioInputDevice } from "../../../../shared/recorder-messages";
import type { InputOption } from "../../channels/channel-types";

export type SetInputDevice = (
	sourceId: string,
	device: AudioInputDevice | null,
	firstChannel: number,
) => Promise<void>;

export interface InputAudioSettingsProps {
	input: InputOption;
	selected: boolean;
	detail?: ChannelInput;
	onSetInputDevice?: SetInputDevice;
}
