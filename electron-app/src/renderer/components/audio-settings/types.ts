import type {
	AudioInputDevice,
	ChannelInput,
} from "../../../shared/channel-input";
import type { InputOption } from "../../lib/types";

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
