import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "../playback/useAudioPlayer";
import { DIAGNOSTICS_SECTION } from "./classes";

interface PlaybackReadoutProps {
	statusText: string;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
}

function rateTrim(sync: AudioSyncMetrics) {
	if (!sync.isCorrecting) return "off";
	const sign = sync.playbackRate > 1 ? "+" : "";
	return `${sign}${((sync.playbackRate - 1) * 100).toFixed(2)}%`;
}

export function PlaybackReadout({
	statusText,
	isPlaying,
	quality,
	sync,
}: PlaybackReadoutProps) {
	const rows: Array<[string, string]> = [
		["Status", statusText],
		["Playing", isPlaying ? "yes" : "no"],
		["Buffer", `${sync.queuedSeconds.toFixed(2)}s`],
		["Avg jitter", `${quality.averageLatencyMs}ms`],
		["Max jitter", `${quality.maxLatencyMs}ms`],
		["Underruns", String(quality.bufferUnderruns)],
		["Timeline misses", String(sync.timelineMisses)],
		["Drift", `${sync.timelineDriftMs}ms`],
		["Schedule error", `${sync.scheduleErrorMs}ms`],
		["Rate trim", rateTrim(sync)],
	];
	return (
		<section
			className={`${DIAGNOSTICS_SECTION} text-xs text-on-surface-variant`}
		>
			<dl className="grid grid-cols-2 gap-x-3 gap-y-2">
				{rows.map(([label, value]) => (
					<div key={label} className="contents">
						<dt>{label}</dt>
						<dd className="text-right text-on-surface">{value}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}
