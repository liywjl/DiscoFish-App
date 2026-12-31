import { useState } from "react";
import {
	ACCENTS,
	type AccentName,
	getAccent,
	setAccent,
} from "../../ui/accent";
import { ToggleChip } from "../../ui/ToggleChip";

const ACCENT_CHIP =
	"flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors border-outline-variant/25 bg-transparent text-on-surface-variant hover:text-on-surface hover:bg-white/5 aria-pressed:border-on-surface/40 aria-pressed:bg-white/10 aria-pressed:text-on-surface";

export function AccentPicker() {
	const [accent, setAccentState] = useState<AccentName>(getAccent);

	function pick(name: AccentName) {
		setAccent(name);
		setAccentState(name);
	}

	return (
		<div className="col-span-12 settings-card">
			<div className="settings-eyebrow mb-3">Accent color</div>
			<div className="flex flex-wrap gap-3" data-testid="accent-picker">
				{ACCENTS.map((option) => (
					<ToggleChip
						key={option.name}
						pressed={accent === option.name}
						onClick={() => pick(option.name)}
						aria-label={`Set accent to ${option.label}`}
						data-testid={`accent-${option.name}`}
						className={ACCENT_CHIP}
					>
						<span
							className="h-3.5 w-3.5 rounded-full"
							style={{ backgroundColor: option.swatch }}
							aria-hidden="true"
						/>
						{option.label}
					</ToggleChip>
				))}
			</div>
		</div>
	);
}
