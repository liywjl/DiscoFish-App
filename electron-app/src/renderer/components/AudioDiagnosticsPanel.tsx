import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "../hooks/useAudioPlayer";
import type { DiagnosticTonesControls } from "../hooks/useDiagnosticTones";
import {
	DIAGNOSTICS_EYEBROW,
	DIAGNOSTICS_SECTION,
} from "./diagnostics/classes";
import { PlaybackReadout } from "./diagnostics/PlaybackReadout";
import { ToneControls } from "./diagnostics/ToneControls";
import { ToneStage } from "./diagnostics/ToneStage";
import { MaterialIcon } from "./MaterialIcon";
import { Modal } from "./Modal";
import { ModalHeader } from "./ModalHeader";

export interface AudioDiagnosticsPanelProps {
	statusText: string;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
	diagnostics: DiagnosticTonesControls;
	onClose: () => void;
	onResync: () => void;
}

const DIAGNOSTICS_SHEET =
	"mt-auto mb-4 w-[calc(100%-2rem)] max-w-md max-h-[88dvh] overflow-y-auto rounded-xl border border-outline-variant/30 bg-surface-high p-4 shadow-2xl backdrop:bg-black/50";
const CLOSE_BUTTON =
	"flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant/30 bg-surface/70 text-on-surface-variant";

const RESYNC_BUTTON =
	"mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-outline-variant/30 bg-surface-highest/70 text-sm font-semibold text-on-surface";

export function AudioDiagnosticsPanel({
	statusText,
	isPlaying,
	quality,
	sync,
	diagnostics,
	onClose,
	onResync,
}: AudioDiagnosticsPanelProps) {
	return (
		<Modal
			label="Audio diagnostics"
			testId="audio-diagnostics-panel"
			onClose={onClose}
			className={DIAGNOSTICS_SHEET}
		>
			<ModalHeader
				className="flex items-center justify-between gap-3"
				close={{
					onClose,
					label: "Close audio diagnostics",
					className: CLOSE_BUTTON,
					iconClassName: "text-lg",
				}}
			>
				<div>
					<h2 className="font-display text-lg font-semibold text-on-surface">
						Audio diagnostics
					</h2>
					<p className="mt-1 text-xs text-on-surface-variant">
						Use headphones and compare each stage at the same phone volume.
					</p>
				</div>
			</ModalHeader>

			<div className="mt-4 space-y-3">
				<ToneControls diagnostics={diagnostics} />
				<ToneStage
					stage={1}
					title="Browser-only tone"
					description="Bypasses capture, server, WebSocket, and stream scheduling."
					buttonClassName="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary"
					testIdPrefix="diagnostics-local"
					durationMs={diagnostics.durationMs}
					onPlay={diagnostics.playLocalTone}
				/>
				<ToneStage
					stage={2}
					title="Server PCM tone"
					description="Tests server, WebSocket, timeline framing, buffer, and mobile playback without captured app audio."
					buttonClassName="rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-on-secondary"
					testIdPrefix="diagnostics-server"
					durationMs={diagnostics.durationMs}
					onPlay={diagnostics.playServerTone}
				/>
				<section className={DIAGNOSTICS_SECTION}>
					<div className={DIAGNOSTICS_EYEBROW}>Stage 3</div>
					<div className="mt-1 text-sm font-semibold text-on-surface">
						Live capture
					</div>
					<p className="mt-1 text-xs text-on-surface-variant">
						If the two tones are clean but captured audio clips, the issue is
						probably source capture level or format.
					</p>
					<button type="button" className={RESYNC_BUTTON} onClick={onResync}>
						<MaterialIcon name="sync" className="text-lg" />
						Resync current stream
					</button>
				</section>
				<PlaybackReadout
					statusText={statusText}
					isPlaying={isPlaying}
					quality={quality}
					sync={sync}
				/>
			</div>
		</Modal>
	);
}
