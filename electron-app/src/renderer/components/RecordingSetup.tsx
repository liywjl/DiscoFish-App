import { useDelayedBusy } from "../hooks/useDelayedBusy";
import { usePermissions } from "../lib/permissions-context";
import { needsRecordingSetup } from "../lib/recording-setup";
import { RecordingAccessPanel } from "./RecordingAccessPanel";

export function RecordingSetup() {
	const permissions = usePermissions();
	const showWaiting = useDelayedBusy(permissions?.busy ?? false);
	if (!permissions || !needsRecordingSetup(permissions)) return null;
	return (
		<section
			className="p-5 md:p-6 text-on-surface no-drag"
			aria-label="Recording setup"
			data-testid="recording-setup"
		>
			{permissions.checking ? (
				<p role="status">Checking recording access…</p>
			) : (
				<RecordingAccessPanel
					permissions={permissions}
					showWaiting={showWaiting}
				/>
			)}
		</section>
	);
}
