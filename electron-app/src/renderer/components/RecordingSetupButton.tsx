import { usePermissions } from "../lib/permissions-context";
import { MaterialIcon } from "./MaterialIcon";

export function RecordingSetupButton() {
	const permissions = usePermissions();
	if (
		!permissions ||
		permissions.checking ||
		(!permissions.blocked && !permissions.issue)
	)
		return null;
	return (
		<button
			type="button"
			onClick={permissions.showSetup}
			className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary"
			aria-haspopup="dialog"
		>
			<MaterialIcon name="verified_user" className="text-base" />
			<span>Mac setup</span>
		</button>
	);
}
