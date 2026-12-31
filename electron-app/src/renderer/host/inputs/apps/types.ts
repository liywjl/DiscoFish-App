import type { ChannelInput } from "../../../../shared/channel-input";
import type { InputOption } from "../../channels/channel-types";
import type { SetInputDevice } from "../InputAudioSettings";
import type { AddMicrophone } from "../MicrophoneSelection";

export type InputTab = "applications" | "microphones";

export interface InputSelectionModalProps {
	onClose: () => void;
	availableInputs: InputOption[];
	selectedInputs: string[];
	selectedDetails?: ChannelInput[];
	onAddInput: (sourceId: string) => void;
	onRemoveInput: (sourceId: string) => void;
	onSetInputDevice?: SetInputDevice;
	onAddMicrophone?: AddMicrophone;
	isLoading?: boolean;
}

export type InputSelectionDialogProps = InputSelectionModalProps & {
	blocked: boolean;
	microphonesEnabled: boolean;
	onShowSetup?: () => void;
};

export type ApplicationInputPanelProps = {
	blocked: boolean;
	isLoading: boolean;
	onShowSetup?: () => void;
	availableInputs: InputOption[];
	selectedInputs: string[];
	selectedDetails: ChannelInput[];
	onAddInput: (sourceId: string) => void;
	onRemoveInput: (sourceId: string) => void;
	onSetInputDevice?: SetInputDevice;
};

type ApplicationInputActions = {
	onFocus: (inputId: string) => void;
	onAddInput: (sourceId: string) => void;
	onRemoveInput: (sourceId: string) => void;
};

export type ApplicationInputListProps = ApplicationInputActions & {
	blocked: boolean;
	isLoading: boolean;
	onShowSetup?: () => void;
	availableInputs: InputOption[];
	selectedInputs: string[];
	selectedDetails: ChannelInput[];
	focusedInputId?: string;
};

export type ApplicationInputCardProps = ApplicationInputActions & {
	input: InputOption;
	selected: boolean;
	focused: boolean;
	detail?: ChannelInput;
};
