import { SupportReportButton } from "../support-report/SupportReportButton";
import { LogoMark } from "../ui/LogoMark";
import { isNativeApp } from "../ui/native-app";
import { HEADER_ICON_BUTTON, HeaderIconButton } from "./HeaderIconButton";

interface ListenHeaderProps {
	onRefresh: () => void;
	onShowInfo: () => void;
	onShowDiagnostics?: () => void;
}

export function ListenHeader({
	onRefresh,
	onShowInfo,
	onShowDiagnostics,
}: ListenHeaderProps) {
	const native = isNativeApp();
	return (
		<header className="flex h-12 shrink-0 items-center justify-between gap-3">
			<div className="flex min-w-0 items-center gap-2.5">
				{!native && <LogoMark className="h-8 w-8 rounded-lg" />}
				<h1 className="truncate font-display text-xl font-semibold tracking-tight text-on-surface">
					{native ? "Channels" : "DiscoFish"}
				</h1>
			</div>

			<div className="flex items-center gap-1">
				{onShowDiagnostics && (
					<HeaderIconButton
						icon="hearing"
						label="Audio diagnostics"
						testId="audio-diagnostics-button"
						onClick={onShowDiagnostics}
						variant="accent"
					/>
				)}
				<SupportReportButton className={HEADER_ICON_BUTTON} />
				<HeaderIconButton
					icon="refresh"
					label="Refresh"
					testId="refresh-button"
					onClick={onRefresh}
				/>
				<HeaderIconButton
					icon="info"
					label="Info"
					testId="info-button"
					onClick={onShowInfo}
				/>
			</div>
		</header>
	);
}
