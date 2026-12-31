import { Tooltip } from "react-tooltip";
import type { HealthLevel } from "./health-assessment";
import { useHealthStatus } from "./useHealthStatus";

const LEVEL_STYLES: Record<
	HealthLevel,
	{ dot: string; text: string; border: string }
> = {
	ok: {
		dot: "bg-emerald-400",
		text: "text-emerald-300",
		border: "border-emerald-400/30",
	},
	warn: {
		dot: "bg-amber-400 animate-pulse",
		text: "text-amber-300",
		border: "border-amber-400/30",
	},
	alert: {
		dot: "bg-rose-400 animate-pulse",
		text: "text-rose-300",
		border: "border-rose-400/35",
	},
	unknown: {
		dot: "bg-on-surface-variant/50",
		text: "text-on-surface-variant",
		border: "border-outline-variant/25",
	},
};

export function HealthStatus() {
	const assessment = useHealthStatus();
	const style = LEVEL_STYLES[assessment.level];

	return (
		<>
			<div
				className={`flex items-center gap-2 rounded-full border ${style.border} bg-surface-container-high/60 px-3 py-1.5 no-drag`}
				data-testid="health-status"
				data-tooltip-id="health-status-tooltip"
				data-tooltip-content={assessment.message}
			>
				<span
					className={`h-2 w-2 rounded-full ${style.dot}`}
					aria-hidden="true"
				/>
				<span className={`text-xs font-medium ${style.text}`}>
					{assessment.label}
				</span>
			</div>
			<Tooltip id="health-status-tooltip" className="!max-w-xs" />
		</>
	);
}
