import { useState } from "react";
import type { IrohNetwork, IrohStatus } from "../../../shared/iroh";
import { hostFetch } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";
import { usePolling } from "../requests/usePolling";
import { CopyButton } from "./CopyButton";

const IROH_POLL_MS = 2000;

export function IrohPanel({ active }: { active: boolean }) {
	const [status, setStatus] = useState<IrohStatus | null>(null);
	const [network, setNetwork] = useState<IrohNetwork>("direct");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	usePolling(
		async (signal) => {
			try {
				const response = await hostFetch("/api/host/iroh", { signal });
				if (!response.ok) throw new Error("Could not read Iroh status");
				const next = (await response.json()) as IrohStatus;
				if (!signal.aborted) setStatus(next);
			} catch (cause) {
				if (!signal.aborted) setError(errorMessage(cause, "Iroh unavailable"));
			}
		},
		{ intervalMs: IROH_POLL_MS, enabled: active },
	);
	async function change(enabled: boolean, reset = false) {
		setBusy(true);
		setError("");
		try {
			const response = await hostFetch(
				reset ? "/api/host/iroh/reset-ticket" : "/api/host/iroh",
				{
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ enabled, network }),
				},
			);
			const next = await response.json();
			if (!response.ok) throw new Error(next.error ?? "Iroh request failed");
			setStatus(next);
		} catch (cause) {
			setError(errorMessage(cause, "Iroh request failed"));
		} finally {
			setBusy(false);
		}
	}
	if (!status?.available) return null;
	return (
		<details
			className="mt-3 border-t border-outline/20 pt-2 text-xs"
			data-testid="iroh-panel"
		>
			<summary className="cursor-pointer font-semibold">Iroh preview</summary>
			<p className="my-2 text-on-surface-variant">
				For Iroh test clients. Phones using the current app should use the
				pairing code above.
			</p>
			{status.enabled ? (
				<>
					<p>
						{status.network === "direct" ? "Local network" : "Internet"} ·{" "}
						{status.connectedPeers} connected
					</p>
					<p className="text-on-surface-variant">
						{status.directPeers} direct · {status.relayedPeers} relayed
					</p>
					<CopyButton
						value={status.ticket ?? ""}
						label="Copy Iroh ticket"
						testId="copy-iroh-ticket"
						disabled={busy}
					/>
					<div className="mt-2 flex gap-3">
						<button
							type="button"
							disabled={busy}
							onClick={() => void change(false)}
						>
							Turn off Iroh
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								if (
									window.confirm(
										"Disconnect Iroh listeners and replace the ticket? The current mobile pairing code stays valid.",
									)
								)
									void change(true, true);
							}}
						>
							Reset Iroh ticket
						</button>
					</div>
				</>
			) : (
				<>
					<label className="block">
						Connection
						<select
							aria-label="Iroh connection"
							value={network}
							onChange={(event) =>
								setNetwork(event.target.value as IrohNetwork)
							}
							disabled={busy}
							className="mt-1 w-full rounded bg-surface-container-highest p-2"
						>
							<option value="direct">Local network</option>
							<option value="internet">Internet with relay fallback</option>
						</select>
					</label>
					<button
						type="button"
						className="btn-primary mt-2 w-full text-xs"
						disabled={busy}
						onClick={() => void change(true)}
					>
						{busy ? "Connecting…" : "Enable Iroh"}
					</button>
				</>
			)}
			{(error || status.error) && (
				<p role="alert" className="mt-2 text-error">
					{error || status.error}
				</p>
			)}
		</details>
	);
}
