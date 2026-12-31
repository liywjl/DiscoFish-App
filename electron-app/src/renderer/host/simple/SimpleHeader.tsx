import { useNavigate } from "react-router-dom";
import { SupportReportButton } from "../../support-report/SupportReportButton";
import { LogoMark } from "../../ui/LogoMark";
import { MaterialIcon } from "../../ui/MaterialIcon";
import { pluralize } from "../../ui/utils";
import { RecordingSetupButton } from "../recording-setup/RecordingSetupButton";

export function SimpleHeader({ listeners }: { listeners: number }) {
	const navigate = useNavigate();
	return (
		<header className="host-header bg-surface flex items-center w-full h-20 pt-3 px-6 md:px-8 sticky top-0 z-50 border-b border-white/5 drag shrink-0">
			<div className="flex flex-1 min-w-0 no-drag">
				<div
					className="flex items-center gap-1.5 rounded-full border border-outline-variant/20 bg-surface-container-high/70 px-3 py-1.5"
					data-testid="listeners-pill"
				>
					<MaterialIcon name="headphones" className="text-secondary" />
					<span className="text-xs font-medium text-on-surface tabular-nums">
						{listeners}
					</span>
					<span className="text-xs text-on-surface-variant">
						{pluralize(listeners, "listener")}
					</span>
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-2 no-drag">
				<LogoMark className="h-8 w-8" />
				<span className="text-xl font-bold tracking-tighter text-on-surface font-headline">
					DiscoFish
				</span>
			</div>
			<div className="flex flex-1 items-center justify-end gap-2 no-drag min-w-0">
				<RecordingSetupButton />
				<SupportReportButton className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-high hover:text-secondary" />
				<button
					type="button"
					onClick={() => navigate("/host/advanced")}
					className="nav-pill"
					data-testid="advanced-button"
				>
					<MaterialIcon name="tune" />
					Advanced
				</button>
			</div>
		</header>
	);
}
