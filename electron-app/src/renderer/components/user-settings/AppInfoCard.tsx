import type { AppMetaPayload } from "../../lib/types";
import { useUpdates } from "../../lib/updates-context";
import { formatDateTime } from "../../lib/utils";

interface AppInfoCardProps {
	meta: AppMetaPayload | null;
	loading: boolean;
	onRefresh: () => void;
}

const PENDING_VALUE = "…";

function describeVersion(version: string) {
	return version.startsWith("0.") ? `${version} (alpha)` : version;
}

export function AppInfoCard({ meta, loading, onRefresh }: AppInfoCardProps) {
	const updates = useUpdates();
	const awaitingMeta = loading && !meta;
	const version = awaitingMeta
		? PENDING_VALUE
		: describeVersion(meta?.version || "—");
	const lastCheck = awaitingMeta
		? PENDING_VALUE
		: formatDateTime(
				updates?.status?.lastUpdateCheckAt ?? meta?.lastUpdateCheckAt,
			);

	return (
		<div className="col-span-12 md:col-span-6 settings-card">
			<div className="settings-eyebrow mb-2">App info</div>
			<div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-4 text-sm text-on-surface">
				<div className="flex items-center justify-between gap-3">
					<div className="text-on-surface-variant">Current version</div>
					<div className="font-semibold">{version}</div>
				</div>
				<div className="mt-2 flex items-center justify-between gap-3">
					<div className="text-on-surface-variant">Last update check</div>
					<div className="font-semibold">{lastCheck}</div>
				</div>
				<button
					type="button"
					className="mt-3 text-xs text-on-surface hover:text-white underline"
					onClick={onRefresh}
				>
					Refresh info
				</button>
			</div>
		</div>
	);
}
