import { DIAGNOSTICS_EYEBROW, DIAGNOSTICS_SECTION } from "./classes";

interface ToneStageProps {
	stage: number;
	title: string;
	description: string;
	buttonClassName: string;
	testIdPrefix: string;
	durationMs: number;
	onPlay: (frequencyHz: number, durationMs: number) => void;
}

const TONES = [
	{ frequencyHz: 440, label: "440Hz" },
	{ frequencyHz: 1000, label: "1kHz" },
];

export function ToneStage({
	stage,
	title,
	description,
	buttonClassName,
	testIdPrefix,
	durationMs,
	onPlay,
}: ToneStageProps) {
	return (
		<section className={DIAGNOSTICS_SECTION}>
			<div className={DIAGNOSTICS_EYEBROW}>Stage {stage}</div>
			<div className="mt-1 text-sm font-semibold text-on-surface">{title}</div>
			<p className="mt-1 text-xs text-on-surface-variant">{description}</p>
			<div className="mt-3 grid grid-cols-2 gap-2">
				{TONES.map((tone) => (
					<button
						key={tone.frequencyHz}
						type="button"
						className={buttonClassName}
						onClick={() => onPlay(tone.frequencyHz, durationMs)}
						data-testid={`${testIdPrefix}-${tone.frequencyHz}`}
					>
						{tone.label}
					</button>
				))}
			</div>
		</section>
	);
}
