import { MaterialIcon } from "../../ui/MaterialIcon";
import type { MaterialIconName } from "../../ui/material-icons";

export interface MobileBottomNavProps {
	onDashboard: () => void;
	onChannels: () => void;
	onBroadcast: () => void;
	onSettings: () => void;
	active: "dashboard" | "channels" | "settings";
}

export function MobileBottomNav({
	onDashboard,
	onChannels,
	onBroadcast,
	onSettings,
	active,
}: MobileBottomNavProps) {
	function navItem(
		key: "dashboard" | "channels" | "settings",
		icon: MaterialIconName,
		label: string,
		onClick: () => void,
	) {
		const isActive = active === key;
		return (
			<button
				type="button"
				onClick={onClick}
				className={`flex flex-col items-center gap-1 no-drag ${
					isActive ? "text-secondary" : "text-on-surface-variant/70"
				}`}
			>
				<MaterialIcon name={icon} />
				<span className={`text-[10px] ${isActive ? "font-bold" : ""}`}>
					{label}
				</span>
			</button>
		);
	}

	return (
		<nav className="md:hidden relative shrink-0 bg-surface-container-low flex justify-around items-center py-3 border-t border-white/5 z-50 no-drag">
			{navItem("dashboard", "dashboard", "DASH", onDashboard)}
			{navItem("channels", "subscriptions", "CHANNELS", onChannels)}
			<div className="relative -top-6">
				<button
					type="button"
					onClick={onBroadcast}
					className="w-14 h-14 bg-primary rounded-full shadow-lg flex items-center justify-center text-on-primary active:scale-95 transition-transform"
					aria-label="Broadcast live"
				>
					<MaterialIcon name="sensors" />
				</button>
			</div>
			{navItem("settings", "settings", "SETTINGS", onSettings)}
		</nav>
	);
}
