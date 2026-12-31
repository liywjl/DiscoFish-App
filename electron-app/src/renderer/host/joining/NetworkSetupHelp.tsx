import { useId, useState } from "react";
import { Modal } from "../../ui/Modal";
import { ModalHeader } from "../../ui/ModalHeader";
import { usePermissions } from "../recording-setup/permissions-context";

const HELP_PANEL =
	"w-[calc(100%-2rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-outline-variant/25 bg-surface-container-low text-left shadow-2xl backdrop:bg-surface-lowest/75 backdrop:backdrop-blur-sm";

export function NetworkSetupHelp() {
	const permissions = usePermissions();
	const [open, setOpen] = useState(false);
	const titleId = useId();
	if (!permissions?.status.supported) return null;
	const close = () => setOpen(false);
	return (
		<>
			<button
				type="button"
				className="text-xs text-on-surface-variant hover:text-on-surface no-drag"
				aria-haspopup="dialog"
				onClick={() => setOpen(true)}
			>
				Phone can’t connect?
			</button>
			{open && (
				<Modal labelledBy={titleId} onClose={close} className={HELP_PANEL}>
					<ModalHeader
						className="flex items-center justify-between gap-4 border-b border-outline-variant/15 px-6 py-4"
						close={{
							onClose: close,
							label: "Close connection help",
							className:
								"rounded-lg p-1 text-on-surface-variant hover:text-on-surface",
						}}
					>
						<h2 id={titleId} className="font-headline font-semibold">
							Phone can’t connect?
						</h2>
					</ModalHeader>
					<div className="space-y-5 p-6 text-sm leading-relaxed">
						<section>
							<h3 className="font-semibold">Use the same Wi-Fi</h3>
							<p className="mt-1 text-on-surface-variant">
								Connect your phone and Mac to the same network. Guest Wi-Fi may
								block connections.
							</p>
						</section>
						<section>
							<h3 className="font-semibold">Allow local access</h3>
							<p className="mt-1 text-on-surface-variant">
								On macOS 15 or later, enable DiscoFish in Privacy &amp; Security
								→ Local Network, if listed.
							</p>
							<button
								type="button"
								className="mt-2 text-primary underline underline-offset-4"
								onClick={() => void permissions.openSettings("network")}
							>
								Open Local Network settings
							</button>
						</section>
						<section>
							<h3 className="font-semibold">Check your firewall</h3>
							<p className="mt-1 text-on-surface-variant">
								If your firewall is on, allow DiscoFish’s incoming connections
								in Network → Firewall → Options.
							</p>
							<button
								type="button"
								className="mt-2 text-primary underline underline-offset-4"
								onClick={() => void permissions.openSettings("firewall")}
							>
								Open Firewall settings
							</button>
						</section>
					</div>
					<footer className="flex justify-end border-t border-outline-variant/15 px-6 py-4">
						<button
							type="button"
							onClick={close}
							className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90"
						>
							Done
						</button>
					</footer>
				</Modal>
			)}
		</>
	);
}
