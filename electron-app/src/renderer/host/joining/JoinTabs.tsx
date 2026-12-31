import { useState } from "react";
import { MaterialIcon } from "../../ui/MaterialIcon";
import type { MaterialIconName } from "../../ui/material-icons";
import { AppPairPanel } from "./AppPairPanel";
import { BrowserPanel } from "./BrowserPanel";
import { IrohPanel } from "./IrohPanel";
import { QrDisplayDialog } from "./QrDisplayDialog";
import { useP2PHost } from "./useP2PHost";

type JoinTabId = "app" | "browser";

const TABS: { id: JoinTabId; label: string; icon: MaterialIconName }[] = [
	{ id: "browser", label: "Browser", icon: "language" },
	{ id: "app", label: "App", icon: "smartphone" },
];

export function JoinTabs({
	showQrDisplay = false,
}: {
	showQrDisplay?: boolean;
}) {
	const [active, setActive] = useState<JoinTabId>("browser");
	const [displayMode, setDisplayMode] = useState<JoinTabId | null>(null);
	const pairing = useP2PHost(active === "app");

	return (
		<div className="w-full min-w-0" data-testid="listen-tabs">
			<div className="flex rounded-lg bg-surface-lowest/70 p-1 gap-1">
				{TABS.map(({ id, label, icon }) => {
					const isActive = id === active;
					return (
						<button
							key={id}
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								setActive(id);
							}}
							className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
								isActive
									? "bg-surface-container-highest text-on-surface"
									: "text-on-surface-variant hover:text-on-surface"
							}`}
							data-testid={`listen-tab-${id}`}
							aria-pressed={isActive}
						>
							<MaterialIcon name={icon} />
							{label}
						</button>
					);
				})}
			</div>

			<div className="mt-2 grid min-w-0 grid-cols-1 gap-y-1.5">
				{TABS.map(({ id }) => {
					const isActive = id === active;
					return (
						<div
							key={id}
							className={`grid min-w-0 grid-rows-subgrid break-words col-start-1 row-span-4 row-start-1 transition-opacity duration-200 ease-out motion-reduce:transition-none ${
								isActive ? "opacity-100" : "opacity-0 pointer-events-none"
							}`}
							aria-hidden={!isActive}
							inert={!isActive}
						>
							{id === "app" ? (
								<AppPairPanel
									pairing={pairing}
									onShowDisplay={
										showQrDisplay ? () => setDisplayMode("app") : undefined
									}
								/>
							) : (
								<BrowserPanel
									onShowDisplay={
										showQrDisplay ? () => setDisplayMode("browser") : undefined
									}
								/>
							)}
						</div>
					);
				})}
			</div>
			<div hidden={active !== "app"}>
				<IrohPanel active={active === "app"} />
			</div>
			{displayMode && (
				<QrDisplayDialog
					initialMode={displayMode}
					pairing={pairing}
					onClose={() => setDisplayMode(null)}
				/>
			)}
		</div>
	);
}
