import { useQrDataUrl } from "../../ui/useQrDataUrl";
import { JoinPanel } from "./JoinPanel";
import { QrFrame } from "./QrFrame";
import { buildBrowserUrl } from "./qr-display-links";
import { ShareActions } from "./ShareActions";
import { useHostInfo } from "./useHostInfo";

export function BrowserPanel({
	onShowDisplay,
}: {
	onShowDisplay?: () => void;
}) {
	const { info } = useHostInfo();
	const listenerUrl = info ? buildBrowserUrl(info, import.meta.env.DEV) : "";

	const browserQr = useQrDataUrl(listenerUrl);

	return (
		<JoinPanel
			testId="listen-path-browser"
			intro={
				<p className="text-[10px] leading-snug text-on-surface-variant/80 text-center">
					<span className="mr-1.5 inline-block rounded-full bg-amber-400/15 px-1.5 py-px align-middle text-[8px] font-bold uppercase tracking-wide text-amber-300">
						Same Wi-Fi
					</span>
					Opens a web page — no install needed.
				</p>
			}
			qr={
				<QrFrame
					dataUrl={browserQr}
					alt="QR code to open the listener page in a browser"
					testId="listen-browser-qr"
				/>
			}
			details={
				<div className="bg-surface-container-highest px-2 py-1.5 rounded">
					<span
						className="block truncate text-[10px] text-on-surface font-mono text-center"
						data-testid="listen-browser-url"
					>
						{listenerUrl || "…"}
					</span>
				</div>
			}
			action={
				<ShareActions
					onShowDisplay={onShowDisplay}
					value={listenerUrl}
					label="Copy listener link"
					testId="listen-copy-browser-url"
				/>
			}
		/>
	);
}
