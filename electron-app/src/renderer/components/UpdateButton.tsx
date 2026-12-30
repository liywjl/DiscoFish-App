import { useState } from "react";
import { getHostBridge } from "../lib/host-api";
import { useUpdates } from "../lib/updates-context";
import { MaterialIcon } from "./MaterialIcon";

export function UpdateButton({ className = "" }: { className?: string }) {
	const updates = useUpdates();
	const [opening, setOpening] = useState(false);
	const [error, setError] = useState(false);
	const update = updates?.status?.update;
	if (!update) return null;

	async function openDownload() {
		setOpening(true);
		setError(false);
		try {
			const open = getHostBridge()?.openUpdateDownload;
			if (!open) throw new Error("Download unavailable");
			await open();
		} catch {
			setError(true);
		} finally {
			setOpening(false);
		}
	}

	return (
		<div className={`no-drag ${className}`}>
			<button
				type="button"
				onClick={openDownload}
				disabled={opening}
				title={`Download DiscoFish ${update.latestVersion} — opens in your browser`}
				className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary disabled:opacity-60"
			>
				<MaterialIcon name="download" className="text-base" />
				{opening ? "Opening download…" : "Update available"}
			</button>
			{error && (
				<p role="status" className="px-3 pb-2 text-xs text-on-surface-variant">
					Couldn’t open the download. Click to retry.
				</p>
			)}
		</div>
	);
}
