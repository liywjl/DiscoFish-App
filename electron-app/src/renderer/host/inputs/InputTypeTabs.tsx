import { MaterialIcon } from "../../ui/MaterialIcon";
import type { MaterialIconName } from "../../ui/material-icons";

export type InputTab = "applications" | "microphones";

const TABS: Array<{ kind: InputTab; icon: MaterialIconName; label: string }> = [
	{ kind: "applications", icon: "window", label: "Applications" },
	{ kind: "microphones", icon: "mic", label: "Microphones" },
];

const TAB =
	"flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium border-transparent text-on-surface-variant hover:bg-surface-high aria-selected:border-primary aria-selected:bg-primary/10 aria-selected:text-primary";

export function InputTypeTabs({
	tab,
	onChange,
}: {
	tab: InputTab;
	onChange: (tab: InputTab) => void;
}) {
	return (
		<div
			className="flex shrink-0 gap-2 border-b border-outline/20 px-5 py-3 sm:px-6"
			role="tablist"
			aria-label="Input type"
		>
			{TABS.map(({ kind, icon, label }) => (
				<button
					key={kind}
					id={`input-tab-${kind}`}
					type="button"
					role="tab"
					aria-selected={tab === kind}
					aria-controls="input-tab-panel"
					onClick={() => onChange(kind)}
					className={TAB}
				>
					<MaterialIcon name={icon} />
					{label}
				</button>
			))}
		</div>
	);
}
