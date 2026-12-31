import type { QrDisplayMode } from "@discofish/protocol";
import { SegmentedControl } from "../../ui/SegmentedControl";

const MODE_LABELS: Record<QrDisplayMode, string> = {
	browser: "Browser",
	app: "App",
	both: "Both",
};

const MODES = Object.keys(MODE_LABELS) as QrDisplayMode[];

const MODE_OPTION =
	"flex-1 rounded-md px-3 py-2 text-xs disabled:opacity-40 text-on-surface-variant aria-pressed:bg-surface-container-highest aria-pressed:text-primary";

interface QrModeSelectorProps {
	mode: QrDisplayMode;
	loading: boolean;
	appSupported: boolean;
	onChange: (mode: QrDisplayMode) => void;
}

export function QrModeSelector({
	mode,
	loading,
	appSupported,
	onChange,
}: QrModeSelectorProps) {
	return (
		<fieldset className="mt-4">
			<legend className="mb-2 text-xs font-semibold">
				Show on the display
			</legend>
			<SegmentedControl
				options={MODES.map((option) => ({
					value: option,
					label: MODE_LABELS[option],
					disabled: loading || (option !== "browser" && !appSupported),
				}))}
				value={mode}
				onChange={onChange}
				className="flex rounded-lg bg-surface-lowest/60 p-1 gap-1"
				optionClassName={MODE_OPTION}
			/>
		</fieldset>
	);
}
