import { MaterialIcon } from "../../ui/MaterialIcon";
import { Modal } from "../../ui/Modal";
import { ModalHeader } from "../../ui/ModalHeader";
import { NetworkSetupHelp } from "../joining/NetworkSetupHelp";
import { usePermissions } from "./permissions-context";
import { RecordingSetup } from "./RecordingSetup";
import { needsRecordingSetup } from "./recording-action";

const SETUP_PANEL =
	"w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-outline-variant/25 bg-surface-container-low shadow-2xl outline-none backdrop:bg-surface-lowest/75 backdrop:backdrop-blur-sm";

export function RecordingSetupModal() {
	const permissions = usePermissions();
	const isNeeded = permissions && needsRecordingSetup(permissions);
	if (!isNeeded || permissions.checking || !permissions.setupOpen) return null;
	const close = permissions.closeSetup;
	return (
		<Modal
			labelledBy="mac-setup-title"
			testId="recording-setup-modal"
			onClose={close}
			className={SETUP_PANEL}
		>
			<ModalHeader
				className="flex items-center justify-between gap-4 px-6 py-4 border-b border-outline-variant/15"
				close={{
					onClose: close,
					label: "Close Mac setup",
					className:
						"rounded-lg p-1 text-on-surface-variant hover:text-on-surface",
				}}
			>
				<h1
					id="mac-setup-title"
					className="flex items-center gap-2 font-headline font-semibold"
				>
					<MaterialIcon name="verified_user" className="text-primary" />
					Mac setup
				</h1>
			</ModalHeader>
			<RecordingSetup />
			<footer className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant/15 px-6 py-4">
				<NetworkSetupHelp />
				<button
					type="button"
					className="text-sm text-on-surface-variant hover:text-on-surface"
					onClick={close}
				>
					Set up later
				</button>
			</footer>
		</Modal>
	);
}
