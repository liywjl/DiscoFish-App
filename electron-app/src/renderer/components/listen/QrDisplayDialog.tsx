import type { QrDisplayMode } from "@discofish/protocol";
import { useRef, useState } from "react";
import { useJoiningDetails } from "../../hooks/useJoiningDetails";
import { needsAppPairing, resolveDisplayUrl } from "../../lib/qr-display-links";
import { Modal } from "../Modal";
import { ModalHeader } from "../ModalHeader";
import { DisplayLinkActions } from "./DisplayLinkActions";
import { PairingStatus } from "./PairingStatus";
import { QrModeSelector } from "./QrModeSelector";

const MODE_HELP: Record<QrDisplayMode, string> = {
	browser: "A browser QR code for guests on the same Wi-Fi. No install needed.",
	app: "A QR code to open or get DiscoFish, over Wi-Fi or mobile data.",
	both: "Two codes: browser on the same Wi-Fi, or DiscoFish over Wi-Fi or mobile data.",
};

const QR_DISPLAY_PANEL =
	"w-[calc(100%-2rem)] max-w-md rounded-xl border border-outline-variant/30 bg-surface-container-low p-6 shadow-2xl backdrop:bg-black/65";

export function QrDisplayDialog({
	initialMode,
	onClose,
}: {
	initialMode: QrDisplayMode;
	onClose: () => void;
}) {
	const [mode, setMode] = useState(initialMode);
	const closeButton = useRef<HTMLButtonElement>(null);
	const joining = useJoiningDetails();
	const pairingCode = joining.p2p?.host?.enabled
		? joining.p2p.host.pairingCode
		: null;
	const needsPairing = Boolean(
		needsAppPairing(mode) && joining.p2p?.supported && !pairingCode,
	);
	const ready = !joining.loading && !joining.error;
	const displayUrl = ready
		? resolveDisplayUrl({ mode, browserUrl: joining.browserUrl, pairingCode })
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
				loading={joining.loading}
				appSupported={Boolean(joining.p2p?.supported)}
				onChange={setMode}
			/>
			<p className="mt-3 min-h-8 text-xs text-on-surface-variant">
				{MODE_HELP[mode]}
			</p>
			{joining.loading && (
				<p role="status" className="mt-2 text-xs">
					Loading joining details…
				</p>
			)}
			<PairingStatus
				p2p={joining.p2p}
				needsPairing={needsPairing}
				enabling={joining.enabling}
				onEnable={() => void joining.enablePairing()}
			/>
			{joining.error && (
				<div className="mt-2 text-xs text-rose-300" role="alert">
					{joining.error}{" "}
					<button
						type="button"
						className="underline"
						onClick={() => joining.retry()}
					>
						Retry
					</button>
				</div>
			)}
			<DisplayLinkActions displayUrl={displayUrl} disabled={joining.enabling} />
			<p className="mt-3 text-[11px] text-on-surface-variant">
				Keep DiscoFish running. Update shared displays if your network address
				or pairing code changes.
			</p>
		</Modal>
	);
}
