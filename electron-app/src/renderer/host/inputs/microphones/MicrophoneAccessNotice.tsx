import type { MicrophoneAccess } from "../../../../shared/recorder-messages";

interface MicrophoneAccessNoticeProps {
	permission?: MicrophoneAccess;
	onOpenSettings: () => void;
}

function isAccessDenied(permission?: MicrophoneAccess) {
	return permission === "denied" || permission === "restricted";
}

export function MicrophoneAccessNotice({
	permission,
	onOpenSettings,
}: MicrophoneAccessNoticeProps) {
	if (permission === "not-determined")
		return (
			<p className="mb-4 text-xs text-on-surface-variant">
				macOS will ask for microphone access when you select an input.
			</p>
		);
	if (!isAccessDenied(permission)) return null;
	return (
		<div className="mb-4 rounded-lg border border-outline/20 bg-surface-high p-3 text-sm text-on-surface">
			<p>
				Microphone access is off. Enable DiscoFish in System Settings → Privacy
				&amp; Security → Microphone.
			</p>
			<button
				type="button"
				className="btn-primary mt-3 text-xs"
				onClick={onOpenSettings}
			>
				Open System Settings
			</button>
			<p className="mt-2 text-xs text-on-surface-variant">
				Quit and reopen DiscoFish if macOS asks you to.
			</p>
		</div>
	);
}
