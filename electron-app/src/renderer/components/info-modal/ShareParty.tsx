import { isPairingDeepLink } from "@discofish/protocol";
import { useMemo } from "react";
import { useQrDataUrl } from "../../hooks/useQrDataUrl";
import { partyShareUrl } from "../../lib/party-share";
import { ShareLink } from "./ShareLink";

const SHARE_QR_WIDTH = 180;

function isAppPairingLink(shareUrl: string | null) {
	return shareUrl !== null && isPairingDeepLink(shareUrl);
}

function shareInstructions(shareUrl: string | null) {
	if (isAppPairingLink(shareUrl))
		return "Scan this QR with DiscoFish on another phone to join the same host over the internet.";
	if (shareUrl)
		return "Share this link with friends on the host’s local network.";
	return "Ask the host for the App pairing QR, or update DiscoFish to share from your phone.";
}

export function ShareParty() {
	const shareUrl = useMemo(() => partyShareUrl(window.location), []);
	const qrUrl = useQrDataUrl(shareUrl ?? "", SHARE_QR_WIDTH);

	return (
		<section className="space-y-3">
			<h3 className="font-display text-base font-semibold text-on-surface">
				Share the party
			</h3>
			<p className="text-xs text-on-surface-variant leading-relaxed">
				{shareInstructions(shareUrl)}
			</p>
			{shareUrl && (
				<div className="flex items-center gap-4 rounded-2xl border border-outline-variant/25 bg-surface-high/60 p-3">
					<div
						className="h-24 w-24 shrink-0 rounded-lg bg-white p-1 flex items-center justify-center"
						data-testid="share-qr"
					>
						{qrUrl ? (
							<img
								src={qrUrl}
								alt="QR code to share this stream"
								className="h-full w-full object-contain"
							/>
						) : (
							<div className="h-full w-full bg-white/40" />
						)}
					</div>
					{isAppPairingLink(shareUrl) ? (
						<p className="text-xs text-on-surface-variant">
							Open DiscoFish and tap Scan QR code.
						</p>
					) : (
						<ShareLink shareUrl={shareUrl} />
					)}
				</div>
			)}
		</section>
	);
}
