import { HealthStatus } from "./HealthStatus";
import { LogoMark } from "./LogoMark";
import { MaterialIcon } from "./MaterialIcon";
import { RecordingSetupButton } from "./RecordingSetupButton";
import { SupportReportButton } from "./SupportReportButton";

interface TopBarProps {
	onSimpleClick: () => void;
	onHowItWorksClick: () => void;
	onUserSettingsClick: () => void;
}

const TOP_BAR =
	"host-header bg-surface flex justify-between items-center gap-2 w-full pt-3 px-4 sticky top-0 z-50 border-b border-white/5 drag shrink-0";

export function TopBar({
	onSimpleClick,
	onHowItWorksClick,
	onUserSettingsClick,
}: TopBarProps) {
	return (
		<header className={TOP_BAR}>
			<div className="flex items-center gap-2.5 no-drag min-w-0">
				<LogoMark className="h-7 w-7 md:h-8 md:w-8" />
				<span className="text-xl font-bold tracking-tighter text-on-surface font-headline">
					DiscoFish
				</span>
			</div>
			<div className="flex items-center gap-2 no-drag shrink-0">
				<RecordingSetupButton />
				<HealthStatus />
				<SupportReportButton className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-high hover:text-secondary" />
				<button
					type="button"
					onClick={onHowItWorksClick}
					className="text-on-surface-variant hover:text-secondary transition-all duration-300 p-2 rounded-lg"
					aria-label="How it works"
					title="How it works"
					data-testid="how-it-works-button"
				>
					<MaterialIcon name="info" className="text-xl" />
				</button>
				<button
					type="button"
					onClick={onUserSettingsClick}
					className="text-on-surface-variant hover:text-secondary transition-all duration-300 p-2 rounded-lg"
					aria-label="Settings"
					title="Settings"
					data-testid="user-settings-button"
				>
					<MaterialIcon name="settings" className="text-xl" />
				</button>
				<button
					type="button"
					onClick={onSimpleClick}
					className="nav-pill"
					data-testid="simple-button"
					title="Switch to simple view"
				>
					<MaterialIcon name="bolt" className="text-base" />
					Simple
				</button>
			</div>
		</header>
	);
}
