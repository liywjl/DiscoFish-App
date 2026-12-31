import type { ChannelInput } from "../../../shared/channel-input";
import { appliedCaptureKey } from "../../lib/device-capture";
import type { InputOption } from "../../lib/types";
import { InputAudioSettings, type SetInputDevice } from "../InputAudioSettings";

interface FocusedInputSettingsProps {
	input: InputOption;
	selectedInputs: string[];
	selectedDetails: ChannelInput[];
	onSetInputDevice?: SetInputDevice;
}

export function FocusedInputSettings({
	input,
	selectedInputs,
	selectedDetails,
	onSetInputDevice,
}: FocusedInputSettingsProps) {
	const detail = selectedDetails.find(
		(candidate) => (candidate.sourceId ?? candidate.streamId) === input.id,
	);
	return (
		<InputAudioSettings
			key={appliedCaptureKey(input.id, detail)}
			input={input}
			selected={selectedInputs.includes(input.id)}
			detail={detail}
			onSetInputDevice={onSetInputDevice}
		/>
	);
}
