import { QrFrame } from "./QrFrame";

interface AppPairQrProps {
	qrDataUrl: string;
	hostEnabled: boolean;
	preparing: boolean;
}

const QR_PLACEHOLDER =
	"absolute inset-0 mx-auto flex max-w-[8.5rem] items-center justify-center rounded-lg bg-surface-container-high px-3 text-center text-[10px] leading-snug text-on-surface-variant";

export function AppPairQr({
	qrDataUrl,
	hostEnabled,
	preparing,
}: AppPairQrProps) {
	return (
		<div className="relative">
			<QrFrame
				dataUrl={hostEnabled ? qrDataUrl : ""}
				alt="QR code to join with DiscoFish or get the app"
				testId="listen-app-qr"
			/>
			{!hostEnabled && (
				<div className={QR_PLACEHOLDER} role="status">
					{preparing
						? "Preparing your pairing code…"
						: "Pair your phone to listen from anywhere."}
				</div>
			)}
		</div>
	);
}
