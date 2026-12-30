import { useEffect } from "react";
import { usePermissions } from "../../lib/permissions-context";

export function OpenRecordingSetup({ onClose }: { onClose: () => void }) {
	const showSetup = usePermissions()?.showSetup;
	useEffect(() => {
		showSetup?.();
		onClose();
	}, [showSetup, onClose]);
	return null;
}
