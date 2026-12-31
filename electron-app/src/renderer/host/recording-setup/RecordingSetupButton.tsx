import { MaterialIcon } from "../../ui/MaterialIcon";
import { usePermissions } from "./permissions-context";
import { needsRecordingSetup } from "./recording-action";

export function RecordingSetupButton() {
	const permissions = usePermissions();
	const isNeeded = permissions && needsRecordingSetup(permissions);
	if (!isNeeded || permissions.checking) return null;
	return (
		<button
			type="button"
			onClick={permissions.showSetup}
			className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary"
			aria-haspopup="dialog"
		>
			<MaterialIcon name="verified_user" />
			<span>Mac setup</span>
		</button>
	);
}
