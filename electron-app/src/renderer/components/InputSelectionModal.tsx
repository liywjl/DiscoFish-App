import { usePermissions } from "../lib/permissions-context";
import { InputSelectionDialog } from "./input-selection/InputSelectionDialog";
import { OpenRecordingSetup } from "./input-selection/OpenRecordingSetup";
import type { InputSelectionModalProps } from "./input-selection/types";

export type { InputSelectionModalProps } from "./input-selection/types";

export function InputSelectionModal(props: InputSelectionModalProps) {
	const permissions = usePermissions();
	const blocked = permissions?.blocked ?? false;
	const microphonesEnabled =
		!!props.onAddMicrophone && (permissions?.status.supported ?? true);
	if (blocked && !microphonesEnabled)
		return <OpenRecordingSetup onClose={props.onClose} />;
	return (
		<InputSelectionDialog
			{...props}
			blocked={blocked}
			microphonesEnabled={microphonesEnabled}
			onShowSetup={permissions?.showSetup}
		/>
	);
}
