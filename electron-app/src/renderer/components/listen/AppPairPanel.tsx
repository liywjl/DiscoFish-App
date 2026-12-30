import { appPairingUrl } from "@discofish/protocol";
import { useP2PHost } from "../../hooks/useP2PHost";
import { useQrDataUrl } from "../../hooks/useQrDataUrl";
import { AppPairQr } from "./AppPairQr";
import { ListenPanel } from "./ListenPanel";
import { PairingControls } from "./PairingControls";
import { ShareActions } from "./ShareActions";

const RESET_CONFIRMATION =
	"Reset your pairing code? The current code stops working immediately, and anyone you shared it with will need the new one.";

const ANYWHERE_BADGE =
	"mr-1.5 inline-block rounded-full bg-secondary/15 px-1.5 py-px align-middle text-[8px] font-bold uppercase tracking-wide text-secondary";

export function AppPairPanel({
	active,
	onShowDisplay,
}: {
	active: boolean;
	onShowDisplay?: () => void;
}) {
	const { status, busy, error, hostEnabled, toggleHost, resetCode } =
		useP2PHost(active);
	const pairingCode = status?.host?.pairingCode;
	const pairingLink = pairingCode ? appPairingUrl(pairingCode) : "";
	const appQr = useQrDataUrl(pairingLink);

	if (status && !status.supported) {
		return (
			<p className="text-[10px] leading-relaxed text-on-surface-variant/70">
				P2P streaming is not supported on this machine.
			</p>
		);
	}

	function confirmReset() {
		if (window.confirm(RESET_CONFIRMATION)) void resetCode();
	}

	return (
		<ListenPanel
			testId="listen-path-app"
			intro={
				<p className="text-[10px] leading-snug text-on-surface-variant/80 text-center">
					<span className={ANYWHERE_BADGE}>Anywhere</span>
					Pair in the app over the internet — no shared Wi-Fi required.
				</p>
			}
			qr={
				<AppPairQr
					qrDataUrl={appQr}
					hostEnabled={hostEnabled}
					preparing={busy || !status}
				/>
			}
			details={
				<>
					{error && (
						<div
							role="alert"
							className="mb-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-100"
						>
							{error}
						</div>
					)}
					<PairingControls
						hostEnabled={hostEnabled}
						connectedPeers={status?.host?.connectedPeers ?? 0}
						busy={busy}
						onResetCode={confirmReset}
						onTurnOff={() => void toggleHost(false)}
					/>
				</>
			}
			action={
				hostEnabled ? (
					<ShareActions
						onShowDisplay={onShowDisplay}
						value={pairingLink}
						label="Copy pairing link"
						testId="listen-copy-pairing-link"
					/>
				) : (
					<button
						type="button"
						className="btn-primary w-full text-xs disabled:opacity-50"
						disabled={busy || !status}
						data-testid="listen-enable-p2p"
						onClick={() => void toggleHost(true)}
					>
						{busy ? "Preparing…" : "Show pairing code"}
					</button>
				)
			}
		/>
	);
}
