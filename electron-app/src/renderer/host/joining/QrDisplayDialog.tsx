import type { QrDisplayMode } from "@discofish/protocol";
import { useRef, useState } from "react";
import { Modal } from "../../ui/Modal";
import { ModalHeader } from "../../ui/ModalHeader";
import { DisplayLinkActions } from "./DisplayLinkActions";
import { PairingStatus } from "./PairingStatus";
import { QrModeSelector } from "./QrModeSelector";
import { needsAppPairing, resolveDisplayUrl } from "./qr-display-links";
import { useDisplayJoining } from "./useDisplayJoining";
import type { P2PHost } from "./useP2PHost";

const MODE_HELP: Record<QrDisplayMode, string> = {
	browser: "A browser QR code for guests on the same Wi-Fi. No install needed.",
	app: "A QR code to open or get DiscoFish, over Wi-Fi or mobile data.",
	both: "Two codes: browser on the same Wi-Fi, or DiscoFish over Wi-Fi or mobile data.",
};

const QR_DISPLAY_PANEL =
	"w-[calc(100%-2rem)] max-w-md rounded-xl border border-outline-variant/30 bg-surface-container-low p-6 shadow-2xl backdrop:bg-black/65";

export function QrDisplayDialog({
	initialMode,
	pairing,
	onClose,
}: {
	initialMode: QrDisplayMode;
	pairing: P2PHost;
	onClose: () => void;
}) {
	const [mode, setMode] = useState(initialMode);
	const closeButton = useRef<HTMLButtonElement>(null);
	const { browserUrl, loading, error, retry } = useDisplayJoining(pairing);
	const { status } = pairing;
	const pairingCode = status?.host?.enabled ? status.host.pairingCode : null;
	const needsPairing = Boolean(
		needsAppPairing(mode) && status?.supported && !pairingCode,
	);
	const isReady = !loading && !error;
	const displayUrl = isReady
		? resolveDisplayUrl({ mode, browserUrl, pairingCode })
		: "";

	return (
		<Modal
			labelledBy="qr-display-title"
			onClose={onClose}
			className={QR_DISPLAY_PANEL}
			initialFocus={closeButton}
		>
			<ModalHeader
				className="flex items-center justify-between gap-3"
				close={{
					onClose,
					label: "Close QR display options",
					className: "text-on-surface-variant",
					buttonRef: closeButton,
				}}
			>
				<h2 id="qr-display-title" className="text-lg font-headline font-bold">
					Share QR display
				</h2>
			</ModalHeader>
			<p className="mt-2 text-sm text-on-surface-variant">
				Open the QR codes on another screen, or share the display link.
			</p>
			<QrModeSelector
				mode={mode}
				loading={loading}
				appSupported={Boolean(status?.supported)}
				onChange={setMode}
			/>
			<p className="mt-3 min-h-8 text-xs text-on-surface-variant">
				{MODE_HELP[mode]}
			</p>
			{loading && (
				<p role="status" className="mt-2 text-xs">
					Loading joining details…
				</p>
			)}
			<PairingStatus
				p2p={status}
				needsPairing={needsPairing}
				enabling={pairing.busy}
				onEnable={() => void pairing.toggleHost(true)}
			/>
			{error && (
				<div className="mt-2 text-xs text-rose-300" role="alert">
					{error}{" "}
					<button type="button" className="underline" onClick={retry}>
						Retry
					</button>
				</div>
			)}
			<DisplayLinkActions displayUrl={displayUrl} disabled={pairing.busy} />
			<p className="mt-3 text-[11px] text-on-surface-variant">
				Keep DiscoFish running. Update shared displays if your network address
				or pairing code changes.
			</p>
		</Modal>
	);
}
