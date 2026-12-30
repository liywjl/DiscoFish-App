import type { UpdateStatus } from "../../../shared/updates";
import { useUpdates } from "../../lib/updates-context";
import { UpdateButton } from "../UpdateButton";

function updateMessage(status: UpdateStatus | null | undefined): string {
	if (!status) return "Update checks are available in the desktop app.";
	if (!status.supported)
		return "Update checks are available in installed releases.";
	if (status.error) return status.error;
	if (status.update)
		return `DiscoFish ${status.update.latestVersion} is available.`;
	return "You’re up to date.";
}

export function UpdatesCard() {
	const updates = useUpdates();
	const checking = updates?.checking ?? false;

	return (
		<div className="col-span-12 md:col-span-6 settings-card">
			<div className="settings-eyebrow mb-3">Updates</div>
			<div className="flex flex-col gap-3">
				<button
					type="button"
					className="w-full rounded-2xl border border-white/10 bg-white/10 hover:bg-white/15 px-4 py-4 text-left transition disabled:opacity-60"
					onClick={() => void updates?.checkForUpdates()}
					disabled={checking || !updates?.status?.supported}
				>
					<div className="font-semibold text-on-surface">
						{checking ? "Checking…" : "Check for updates"}
					</div>
					<div className="mt-1 text-xs text-on-surface-variant">
						New versions open in your browser to download.
					</div>
				</button>
				<p role="status" className="text-xs text-on-surface-variant">
					{updateMessage(updates?.status)}
				</p>
				<UpdateButton />
			</div>
		</div>
	);
}
