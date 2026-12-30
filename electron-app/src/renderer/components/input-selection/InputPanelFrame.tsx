import type { ReactNode } from "react";
import type { InputTab } from "./types";

const PANEL_BODY =
	"min-h-0 flex-1 overflow-y-auto sm:grid sm:grid-cols-[minmax(0,1fr)_270px] sm:overflow-hidden";

interface InputPanelFrameProps {
	tab?: InputTab;
	children: ReactNode;
}

export function InputPanelFrame({ tab, children }: InputPanelFrameProps) {
	if (!tab)
		return (
			<div id="input-tab-panel" className={PANEL_BODY}>
				{children}
			</div>
		);
	return (
		<div
			id="input-tab-panel"
			role="tabpanel"
			aria-labelledby={`input-tab-${tab}`}
			className={PANEL_BODY}
		>
			{children}
		</div>
	);
}
