import { SITE_ORIGIN } from "@discofish/protocol";
import type { AudioQualityMetrics } from "../hooks/useAudioPlayer";
import type { ConnectionStatus } from "../lib/listener-connection";
import { AudioDropTips } from "./info-modal/AudioDropTips";
import { ConnectionPill } from "./info-modal/ConnectionPill";
import { ShareParty } from "./info-modal/ShareParty";
import { Modal } from "./Modal";
import { ModalHeader } from "./ModalHeader";

export interface InfoModalProps {
	onClose: () => void;
	status: ConnectionStatus;
	isPlaying: boolean;
	quality: AudioQualityMetrics;
}

const INFO_PANEL =
	"w-[calc(100%-2rem)] max-w-md max-h-[85vh] rounded-xl border border-outline-variant/15 bg-surface-low overflow-hidden shadow-lg open:flex flex-col backdrop:bg-black/60";
const FEEDBACK_LINK =
	"text-secondary underline decoration-secondary/40 underline-offset-2 hover:decoration-secondary";

export function InfoModal({
	onClose,
	status,
	isPlaying,
	quality,
}: InfoModalProps) {
	return (
		<Modal
			label="How it works"
			testId="info-modal"
			onClose={onClose}
			className={INFO_PANEL}
		>
			<ModalHeader
				className="flex items-center justify-between bg-surface-high px-5 py-4 shrink-0 border-b border-white/5"
				close={{
					onClose,
					className:
						"text-on-surface-variant hover:text-on-surface p-2 rounded-lg",
					iconClassName: "text-xl",
					testId: "close-info-modal-button",
				}}
			>
				<div className="font-display text-xl font-semibold tracking-tight text-on-surface">
					How it works
				</div>
			</ModalHeader>

			<div className="flex-1 p-5 overflow-auto space-y-5">
				<ConnectionPill
					status={status}
					isPlaying={isPlaying}
					quality={quality}
				/>
				<AudioDropTips />
				<ShareParty />
				<section className="space-y-2 pt-1">
					<h3 className="font-display text-base font-semibold text-on-surface">
						Feedback & feature requests
					</h3>
					<p className="text-xs text-on-surface-variant leading-relaxed">
						Have an idea, or found something broken?{" "}
						<a
							href={SITE_ORIGIN}
							target="_blank"
							rel="noreferrer"
							className={FEEDBACK_LINK}
							data-testid="feedback-link"
						>
							Let us know on the website
						</a>
						.
					</p>
				</section>
			</div>
		</Modal>
	);
}
