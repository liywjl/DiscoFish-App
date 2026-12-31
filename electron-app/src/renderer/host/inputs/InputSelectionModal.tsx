import { usePermissions } from "../recording-setup/permissions-context";
import { InputSelectionDialog } from "./apps/InputSelectionDialog";
import { OpenRecordingSetup } from "./apps/OpenRecordingSetup";
import type { InputSelectionModalProps } from "./apps/types";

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
