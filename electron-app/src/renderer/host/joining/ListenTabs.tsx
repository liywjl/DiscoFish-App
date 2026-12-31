import { useState } from "react";
import { MaterialIcon } from "../../ui/MaterialIcon";
import type { MaterialIconName } from "../../ui/material-icons";
import { AppPairPanel } from "./AppPairPanel";
import { BrowserPanel } from "./BrowserPanel";
import { IrohPanel } from "./IrohPanel";
import { QrDisplayDialog } from "./QrDisplayDialog";
import type { ListenTabId } from "./types";

const TAB_META: Record<ListenTabId, { label: string; icon: MaterialIconName }> =
	{
		app: { label: "App", icon: "smartphone" },
		browser: { label: "Browser", icon: "language" },
	};

export function ListenTabs({
	tabs,
	defaultTab,
	showQrDisplay = false,
}: {
	tabs: ListenTabId[];
	defaultTab?: ListenTabId;
	showQrDisplay?: boolean;
}) {
	const [active, setActive] = useState<ListenTabId>(defaultTab ?? "browser");
	const [displayMode, setDisplayMode] = useState<ListenTabId | null>(null);

	return (
		<div className="w-full min-w-0" data-testid="listen-tabs">
			<div className="flex rounded-lg bg-surface-lowest/70 p-1 gap-1">
				{tabs.map((id) => {
					const meta = TAB_META[id];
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
							<MaterialIcon name={meta.icon} />
							{meta.label}
						</button>
					);
				})}
			</div>

			<div className="mt-2 grid min-w-0 grid-cols-1 gap-y-1.5">
				{tabs.map((id) => {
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
									active={isActive}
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
			{tabs.includes("app") && (
				<div hidden={active !== "app"}>
					<IrohPanel active={active === "app"} />
				</div>
			)}
			{displayMode && (
				<QrDisplayDialog
					initialMode={displayMode}
					onClose={() => setDisplayMode(null)}
				/>
			)}
		</div>
	);
}
