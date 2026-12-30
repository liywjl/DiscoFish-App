import { useState } from "react";
import { useAppMeta } from "../hooks/useAppMeta";
import { AutomationSettings } from "./AutomationSettings";
import { Modal } from "./Modal";
import { ModalHeader } from "./ModalHeader";
import { AccentPicker } from "./user-settings/AccentPicker";
import { AnimatedThemesSetting } from "./user-settings/AnimatedThemesSetting";
import { AppInfoCard } from "./user-settings/AppInfoCard";
import { UpdatesCard } from "./user-settings/UpdatesCard";

export interface UserSettingsModalProps {
	onClose: () => void;
}

const SETTINGS_PANEL =
	"w-[min(980px,92vw)] h-[min(620px,86vh)] max-w-none max-h-none open:flex flex-col rounded-xl border border-outline-variant/15 bg-surface-low overflow-hidden shadow-lg backdrop:bg-black/60";
const CLOSE_BUTTON =
	"rounded-xl border border-white/10 bg-white/10 hover:bg-white/15 px-3 py-2 text-on-surface-variant hover:text-on-surface transition-colors";

export function UserSettingsModal({ onClose }: UserSettingsModalProps) {
	const [automationPage, setAutomationPage] = useState(false);
	const appMeta = useAppMeta();

	return (
		<Modal
			label="User settings"
			testId="user-settings-modal"
			onClose={onClose}
			className={SETTINGS_PANEL}
		>
			<ModalHeader
				className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 bg-black/20 px-6 py-5"
				close={{
					onClose,
					className: CLOSE_BUTTON,
					iconClassName: "!text-xl !leading-none",
				}}
			>
				<div className="min-w-0">
					<div className="text-lg font-semibold text-on-surface">
						User settings
					</div>
					<div className="mt-1 text-xs text-on-surface-variant">
						Manage application settings.
					</div>
				</div>
			</ModalHeader>

			<div className="min-h-0 flex-1 p-6 overflow-auto">
				{appMeta.error && (
					<div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-100 mb-4">
						{appMeta.error}
					</div>
				)}

				{automationPage ? (
					<AutomationSettings onBack={() => setAutomationPage(false)} />
				) : (
					<div className="grid grid-cols-12 gap-4">
						<button
							type="button"
							className="col-span-12 rounded-xl border border-white/10 bg-white/5 p-5 text-left hover:bg-white/10"
							onClick={() => setAutomationPage(true)}
						>
							<div className="font-semibold text-on-surface">
								Command line & automation
							</div>
							<p className="mt-1 text-sm text-on-surface-variant">
								Set up the CLI or connect a local AI agent with MCP.
							</p>
						</button>
						<AccentPicker />
						<AnimatedThemesSetting />
						<AppInfoCard
							meta={appMeta.meta}
							loading={appMeta.loading}
							onRefresh={() => void appMeta.refresh()}
						/>
						<UpdatesCard />
					</div>
				)}
			</div>
		</Modal>
	);
}
