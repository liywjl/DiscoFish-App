import type { MicrophoneOption } from "../../lib/microphone-options";

export interface FocusedMicrophoneProps {
	option: MicrophoneOption;
	description: string;
	resumable: boolean;
	busy: boolean;
	onResume: (option: MicrophoneOption) => void;
	onToggle: (option: MicrophoneOption) => void;
}

export type MicrophoneSettingsPanelProps = Omit<
	FocusedMicrophoneProps,
	"option"
> & {
	option?: MicrophoneOption;
};
