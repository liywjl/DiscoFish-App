import type { PermissionsState } from "../lib/permissions-context";
import {
	isAccessCheckUnavailable,
	needsAudioRepair,
	recordingAction,
	waitingHint,
} from "../lib/recording-setup";
import { AlreadyEnabledDetails } from "./AlreadyEnabledDetails";
import { SystemSettingsExample } from "./SystemSettingsExample";

export function RecordingAccessPanel({
	permissions,
	showWaiting,
}: {
	permissions: PermissionsState;
	showWaiting: boolean;
}) {
	const { busy, status, issue, settingsTitle } = permissions;
	const action = recordingAction(permissions);
	const isWaiting = busy && showWaiting;
	const hint = isWaiting ? waitingHint(permissions) : action.hint;
	const problem = issue || status.error;
	const act = () => {
		if (!busy) void action.run();
	};
	return (
		<div className="grid gap-6 md:grid-cols-2 items-center">
			<div>
				<p className="mb-3 text-xs font-medium text-amber-300">
					{action.statusLabel}
				</p>
				<h2 className="font-headline font-semibold text-xl mb-2">
					{needsAudioRepair(permissions)
						? "Let’s fix audio setup"
						: "Enable app audio"}
				</h2>
				<p className="text-sm text-on-surface-variant leading-relaxed">
					Allow DiscoFish to broadcast audio from your apps. Only audio is
					shared.
				</p>
				{problem && (
					<p role="alert" className="mt-3 text-sm text-amber-300">
						{problem}
					</p>
				)}
				<button
					type="button"
					className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
					aria-disabled={busy}
					aria-busy={busy}
					aria-describedby="recording-action-hint"
					onClick={act}
					data-testid="recording-primary-action"
				>
					{action.label}
				</button>
				<p
					id="recording-action-hint"
					role="status"
					className="mt-3 min-h-10 text-xs leading-5 text-on-surface-variant"
				>
					{hint}
				</p>
				{!isAccessCheckUnavailable(permissions) && (
					<AlreadyEnabledDetails onRestart={() => void permissions.restart()} />
				)}
				{permissions.development && (
					<p className="mt-3 text-xs text-on-surface-variant">
						Development build: look for Electron or AudioCapture.
					</p>
				)}
			</div>
			<SystemSettingsExample settingsTitle={settingsTitle} />
		</div>
	);
}
