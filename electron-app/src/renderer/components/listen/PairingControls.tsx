import { MaterialIcon } from "../MaterialIcon";

interface PairingControlsProps {
	hostEnabled: boolean;
	connectedPeers: number;
	busy: boolean;
	onResetCode: () => void;
	onTurnOff: () => void;
}

const TEXT_BUTTON =
	"rounded px-1 py-0.5 transition-colors hover:bg-surface-container-highest hover:text-on-surface disabled:opacity-50";

function listeningLabel(connectedPeers: number) {
	return connectedPeers === 0
		? "Nobody listening yet"
		: `${connectedPeers} listening`;
}

export function PairingControls({
	hostEnabled,
	connectedPeers,
	busy,
	onResetCode,
	onTurnOff,
}: PairingControlsProps) {
	const hasListeners = connectedPeers > 0;
	return (
		<div
			className={hostEnabled ? "" : "invisible"}
			inert={!hostEnabled}
			aria-hidden={!hostEnabled}
		>
			<p className="text-center text-[10px] leading-snug text-on-surface-variant/70">
				Scan with your phone’s camera to join or get the app.
			</p>
			<div className="mt-1.5 flex items-center justify-between gap-2">
				<div
					className={`flex min-w-0 items-center gap-1 ${hasListeners ? "text-secondary" : "text-on-surface-variant/60"}`}
					data-testid="listen-peer-count"
				>
					<MaterialIcon
						name={hasListeners ? "graphic_eq" : "person_off"}
						className="text-xs"
					/>
					<span className="truncate text-[10px] font-semibold">
						{listeningLabel(connectedPeers)}
					</span>
				</div>
				<div className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-on-surface-variant/60">
					<button
						type="button"
						className={TEXT_BUTTON}
						disabled={busy}
						data-testid="listen-reset-code"
						onClick={onResetCode}
					>
						Reset
					</button>
					<span aria-hidden="true">·</span>
					<button
						type="button"
						className={TEXT_BUTTON}
						disabled={busy}
						data-testid="listen-disable-p2p"
						onClick={onTurnOff}
					>
						Turn off
					</button>
				</div>
			</div>
		</div>
	);
}
