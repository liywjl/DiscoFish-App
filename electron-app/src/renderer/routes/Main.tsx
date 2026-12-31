import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CapacityNotice } from "../components/CapacityNotice";
import { ChannelList } from "../components/ChannelList";
import { ErrorBanner } from "../components/ErrorBanner";
import { HowItWorksModal } from "../components/HowItWorksModal";
import { ListenerSettingsProvider } from "../components/ListenerSettingsProvider";
import { MobileBottomNav } from "../components/MobileBottomNav";
import { Sidebar } from "../components/Sidebar";
import { TopBar } from "../components/TopBar";
import { UserSettingsModal } from "../components/UserSettingsModal";
import { useServerErrors } from "../hooks/useServerErrors";

export default function Main() {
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
