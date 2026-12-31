import type { Channel, InputOption } from "../channels/channel-types";
import { useChannelActions } from "../channels/use-channels-context";
import { InputSelectionModal } from "./InputSelectionModal";

interface ChannelInputsDialogProps {
	channel: Channel;
	availableInputs: InputOption[];
	isLoading?: boolean;
	onClose: () => void;
}

export function ChannelInputsDialog({
	channel,
	availableInputs,
	isLoading,
	onClose,
}: ChannelInputsDialogProps) {
	const { addInput, addMicrophone, removeInput, setInputDevice } =
		useChannelActions();

	return (
		<InputSelectionModal
			onClose={onClose}
			availableInputs={availableInputs}
			selectedInputs={channel.inputs.map(
				(input) => input.sourceId ?? input.streamId,
			)}
			selectedDetails={channel.inputs}
			isLoading={isLoading}
			onAddInput={(sourceId) => addInput(channel.id, sourceId)}
			onAddMicrophone={(device, inputChannel) =>
				addMicrophone(channel.id, device, inputChannel)
			}
			onSetInputDevice={(sourceId, device, pair) =>
				setInputDevice(channel.id, sourceId, device, pair)
			}
			onRemoveInput={(sourceId) => removeInput(channel.id, sourceId)}
		/>
	);
}
