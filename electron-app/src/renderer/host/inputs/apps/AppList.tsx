import type { ChannelInput } from "../../../../shared/channel-input";
import { MaterialIcon } from "../../../ui/MaterialIcon";
import type { AppOption } from "../../channels/channel-types";
import { findInput } from "../../channels/input-source";
import { AppCard } from "./AppCard";

interface AppListProps {
	apps: AppOption[];
	inputs: ChannelInput[];
	focusedId?: string;
	blocked: boolean;
	isLoading: boolean;
	onShowSetup?: () => void;
	onToggle: (appId: string) => void;
	onFocus: (appId: string) => void;
}

export function AppList({
	apps,
	inputs,
	focusedId,
	blocked,
	isLoading,
	onShowSetup,
	onToggle,
	onFocus,
}: AppListProps) {
	if (blocked)
		return (
			<div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
				<MaterialIcon name="lock" className="text-on-surface-variant" />
				<p className="text-sm text-on-surface">
					Allow recording access to select application audio.
				</p>
				<button
					type="button"
					className="btn-primary text-sm"
					onClick={onShowSetup}
				>
					Set up application audio
				</button>
			</div>
		);
	if (isLoading)
		return (
			<div
				className="flex min-h-48 flex-col items-center justify-center text-center"
				data-testid="loading-inputs"
			>
				<div className="mb-4 h-10 w-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
				<p className="text-lg text-on-surface">Detecting audio sources...</p>
				<p className="mt-2 text-sm text-on-surface-variant">
					Scanning for available applications.
				</p>
			</div>
		);
	if (apps.length === 0)
		return (
			<div
				className="flex min-h-48 flex-col items-center justify-center text-center"
				data-testid="no-inputs-detected"
			>
				<MaterialIcon name="mic_off" className="mb-3 text-outline" />
				<p className="text-lg text-on-surface">No inputs detected</p>
				<p className="mt-2 text-sm text-on-surface-variant">
					Make sure your audio sources are active and try refreshing.
				</p>
			</div>
		);
	return (
		<>
			<div className="mb-3 text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
				Available audio sources
			</div>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-2">
				{apps.map((app) => (
					<AppCard
						key={app.id}
						app={app}
						input={findInput(inputs, app.id)}
						focused={focusedId === app.id}
						onToggle={onToggle}
						onFocus={onFocus}
					/>
				))}
			</div>
		</>
	);
}
