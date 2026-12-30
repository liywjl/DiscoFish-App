import { MaterialIcon } from "./MaterialIcon";
import { Modal } from "./Modal";
import { ModalHeader } from "./ModalHeader";

export interface HowItWorksModalProps {
	onClose: () => void;
}

const STEPS = [
	{
		n: 1,
		icon: "add_circle",
		title: "Create a channel",
		desc: "One channel = one broadcast. Add Channel for more — e.g. different rooms or audiences.",
		text: "text-accent-pink",
		bg: "bg-accent-pink/10",
	},
	{
		n: 2,
		icon: "input",
		title: "Select inputs",
		desc: "Choose apps or windows. Audio is captured at the source so listeners hear your machine.",
		text: "text-accent-cyan",
		bg: "bg-accent-cyan/10",
	},
	{
		n: 3,
		icon: "language",
		title: "Choose how to connect",
		desc: "Browser listeners join your local network. Mobile app listeners connect peer to peer over the internet.",
		text: "text-accent-amber",
		bg: "bg-accent-amber/10",
	},
	{
		n: 4,
		icon: "headphones",
		title: "Share & listen",
		desc: "Share the Browser QR for local listening, or the App pairing QR to listen over the internet.",
		text: "text-accent-green",
		bg: "bg-accent-green/10",
	},
];

const HOW_IT_WORKS_PANEL =
	"open:flex min-h-0 max-h-[min(88vh,640px)] w-[min(800px,92vw)] max-w-none flex-col overflow-hidden rounded-xl border border-outline-variant/15 bg-surface-low shadow-lg max-sm:max-h-[90vh] backdrop:bg-black/60";

export function HowItWorksModal({ onClose }: HowItWorksModalProps) {
	return (
		<Modal
			label="How it works"
			testId="how-it-works-modal"
			onClose={onClose}
			className={HOW_IT_WORKS_PANEL}
		>
			<ModalHeader
				className="flex shrink-0 items-center justify-between border-b border-white/5 bg-surface-high px-5 py-3.5"
				close={{
					onClose,
					className:
						"rounded-lg p-2 text-on-surface-variant hover:text-on-surface",
					iconClassName: "text-xl",
					testId: "close-how-it-works-button",
				}}
			>
				<div>
					<div className="font-display text-lg font-semibold tracking-tight text-on-surface">
						How it works
					</div>
					<p className="mt-0.5 font-sans text-xs text-on-surface-variant sm:text-[13px]">
						Four steps to share audio with your listeners.
					</p>
				</div>
			</ModalHeader>

			<div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
				<div className="grid grid-cols-2 gap-3 sm:gap-3.5">
					{STEPS.map((step) => (
						<div
							key={step.n}
							className="flex min-w-0 flex-col rounded-xl border border-outline-variant/20 bg-surface-container-high/40 p-3.5 sm:p-4"
						>
							<div className="flex items-center gap-2.5">
								<div
									className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${step.bg} ${step.text}`}
								>
									<MaterialIcon name={step.icon} className="text-xl" />
								</div>
								<span
									className={`text-[10px] font-bold uppercase tracking-widest ${step.text}`}
								>
									Step {step.n}
								</span>
							</div>
							<h3 className="mt-2.5 font-display text-sm font-semibold leading-snug text-on-surface">
								{step.title}
							</h3>
							<p className="mt-1.5 text-[13px] leading-snug text-on-surface-variant sm:text-sm sm:leading-snug">
								{step.desc}
							</p>
						</div>
					))}
				</div>
			</div>
		</Modal>
	);
}
