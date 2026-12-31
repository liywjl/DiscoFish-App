import type { P2PStatus } from "../../../shared/host-payloads";

interface PairingStatusProps {
	p2p: P2PStatus | null;
	needsPairing: boolean;
	enabling: boolean;
	onEnable: () => void;
}

export function PairingStatus({
	p2p,
	needsPairing,
	enabling,
	onEnable,
}: PairingStatusProps) {
	if (p2p && !p2p.supported)
		return (
			<p className="mt-2 text-xs text-on-surface-variant">
				App pairing is unavailable on this host.
			</p>
		);
	if (!needsPairing) return null;
	return (
		<button
			type="button"
			className="btn-secondary mt-2 w-full text-xs"
			disabled={enabling}
			onClick={onEnable}
		>
			{enabling ? "Enabling…" : "Enable app pairing"}
		</button>
	);
}
