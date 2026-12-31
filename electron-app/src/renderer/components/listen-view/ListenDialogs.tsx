import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "../../hooks/useAudioPlayer";
import type { DiagnosticTonesControls } from "../../hooks/useDiagnosticTones";
import type { ConnectionStatus } from "../../lib/listener-connection";
import { AudioDiagnosticsPanel } from "../AudioDiagnosticsPanel";
import { InfoModal } from "../InfoModal";

export type ListenDialog = "info" | "diagnostics";

interface ListenDialogsProps {
	dialog: ListenDialog | null;
	status: ConnectionStatus;
	statusText: string;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
	sync: AudioSyncMetrics;
	diagnostics?: DiagnosticTonesControls;
	onClose: () => void;
	onResync: () => void;
}

export function ListenDialogs({
	dialog,
	status,
	statusText,
	isPlaying,
	quality,
	sync,
	diagnostics,
	onClose,
	onResync,
}: ListenDialogsProps) {
	if (dialog === "info") {
		return (
			<InfoModal
				onClose={onClose}
				status={status}
				quality={quality}
				isPlaying={isPlaying}
			/>
		);
	}
	if (dialog === "diagnostics" && diagnostics) {
		return (
			<AudioDiagnosticsPanel
				statusText={statusText}
				isPlaying={isPlaying}
				quality={quality}
				sync={sync}
				diagnostics={diagnostics}
				onClose={onClose}
				onResync={onResync}
			/>
		);
	}
	return null;
}
