import type { ReactNode } from "react";
import { MaterialIcon } from "../../ui/MaterialIcon";

interface SourceCardProps {
	selected: boolean;
	focused: boolean;
	settingsButton: ReactNode;
	children: ReactNode;
}

const SOURCE_CARD = "relative min-w-0 rounded-xl border";
const SELECTED_SOURCE = "border-primary bg-primary/10";
const UNSELECTED_SOURCE = "border-outline/20 bg-surface-container-low";
const FOCUSED_SOURCE =
	"ring-2 ring-outline/40 ring-offset-2 ring-offset-surface-low";

export function SourceCard({
	selected,
	focused,
	settingsButton,
	children,
}: SourceCardProps) {
	return (
		<div
			className={`${SOURCE_CARD} ${selected ? SELECTED_SOURCE : UNSELECTED_SOURCE} ${focused ? FOCUSED_SOURCE : ""}`}
		>
			{children}
			{selected && (
				<>
					<span className="pointer-events-none absolute right-2 top-2 text-primary">
						<MaterialIcon name="check_circle" />
					</span>
					{settingsButton}
				</>
			)}
		</div>
	);
}
