import {
	SegmentedControl,
	type SegmentedOption,
} from "../../ui/SegmentedControl";
import type { AudioOutputMode } from "../playback/audio-output-graph";
import { DIAGNOSTICS_EYEBROW, DIAGNOSTICS_SECTION } from "./classes";
import type { DiagnosticTonesControls } from "./useDiagnosticTones";

const MS_PER_SECOND = 1000;
const DURATIONS: SegmentedOption<number>[] = [2000, 5000, 10000].map(
	(durationMs) => ({
		value: durationMs,
		label: `${durationMs / MS_PER_SECOND}s`,
	}),
);
const OUTPUT_MODES: SegmentedOption<AudioOutputMode>[] = [
	{
		value: "media-stream",
		label: "Background",
		testId: "diagnostics-output-media-stream",
	},
	{ value: "direct", label: "Direct", testId: "diagnostics-output-direct" },
];
const DURATION_OPTION =
	"rounded-lg border px-3 py-2 text-sm font-semibold border-outline-variant/30 text-on-surface-variant aria-pressed:border-primary aria-pressed:bg-primary/20 aria-pressed:text-on-surface";
const OUTPUT_OPTION =
	"rounded-lg border px-3 py-2 text-sm font-semibold border-outline-variant/30 text-on-surface-variant aria-pressed:border-secondary aria-pressed:bg-secondary/20 aria-pressed:text-on-surface";

function nowTestingLabel({
	activeToneLabel,
	remainingMs,
}: DiagnosticTonesControls) {
	if (!activeToneLabel) return "No tone running";
	const remainingSeconds = Math.max(0, Math.ceil(remainingMs / MS_PER_SECOND));
	return `${activeToneLabel} - ${remainingSeconds}s left`;
}

export function ToneControls({
	diagnostics,
}: {
	diagnostics: DiagnosticTonesControls;
}) {
	return (
		<section className={DIAGNOSTICS_SECTION}>
			<div className="flex items-center justify-between gap-3">
				<div>
					<div className={DIAGNOSTICS_EYEBROW}>Now testing</div>
					<div className="mt-1 text-sm font-semibold text-on-surface">
						{nowTestingLabel(diagnostics)}
					</div>
				</div>
				<button
					type="button"
					className="rounded-lg border border-outline-variant/30 px-3 py-2 text-sm font-semibold text-on-surface disabled:opacity-40"
					onClick={diagnostics.stopTone}
					disabled={!diagnostics.activeToneLabel}
					data-testid="diagnostics-stop-tone"
				>
					Stop
				</button>
			</div>
			<SegmentedControl
				options={DURATIONS}
				value={diagnostics.durationMs}
				onChange={diagnostics.setDurationMs}
				className="mt-3 grid grid-cols-3 gap-2"
				optionClassName={DURATION_OPTION}
			/>
			<SegmentedControl
				options={OUTPUT_MODES}
				value={diagnostics.outputMode}
				onChange={diagnostics.setOutputMode}
				className="mt-3 grid grid-cols-2 gap-2"
				optionClassName={OUTPUT_OPTION}
			/>
		</section>
	);
}
