import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChannelList } from "./channels/ChannelList";
import { CapacityNotice } from "./joining/CapacityNotice";
import { HowItWorksModal } from "./joining/HowItWorksModal";
import { ErrorBanner } from "./layout/ErrorBanner";
import { MobileBottomNav } from "./layout/MobileBottomNav";
import { Sidebar } from "./layout/Sidebar";
import { TopBar } from "./layout/TopBar";
import { useServerErrors } from "./layout/useServerErrors";
import { ListenerSettingsProvider } from "./settings/ListenerSettingsProvider";
import { UserSettingsModal } from "./settings/UserSettingsModal";

export default function AdvancedPage() {
	const navigate = useNavigate();
	const [userOpen, setUserOpen] = useState(false);
	const [howOpen, setHowOpen] = useState(false);
	const [mobileNav, setMobileNav] = useState<
		"dashboard" | "channels" | "settings"
	>("channels");

	const { errors, dismiss: dismissError } = useServerErrors();

	const scrollToChannels = useCallback(() => {
		document
			.getElementById("channel-section")
			?.scrollIntoView({ behavior: "smooth", block: "start" });
	}, []);

	return (
		<ListenerSettingsProvider>
			<div
				className="h-full flex flex-col overflow-hidden bg-surface text-on-surface"
				data-testid="main-page"
			>
				{userOpen && <UserSettingsModal onClose={() => setUserOpen(false)} />}
				{howOpen && <HowItWorksModal onClose={() => setHowOpen(false)} />}

				<TopBar
					onSimpleClick={() => navigate("/host")}
					onHowItWorksClick={() => {
						setUserOpen(false);
						setHowOpen((prev) => !prev);
					}}
					onUserSettingsClick={() => {
						setHowOpen(false);
						setUserOpen((prev) => !prev);
					}}
				/>

				<ErrorBanner errors={errors} onDismiss={dismissError} />
				<CapacityNotice />

				<div className="flex flex-1 min-h-0">
					<Sidebar />

					<ChannelList />
				</div>

				<MobileBottomNav
					active={mobileNav}
					onDashboard={() => {
						setMobileNav("dashboard");
						scrollToChannels();
					}}
					onChannels={() => {
						setMobileNav("channels");
						scrollToChannels();
					}}
					onBroadcast={() => {
						scrollToChannels();
					}}
					onSettings={() => {
						setMobileNav("settings");
						setUserOpen(true);
					}}
				/>
			</div>
		</ListenerSettingsProvider>
	);
}
