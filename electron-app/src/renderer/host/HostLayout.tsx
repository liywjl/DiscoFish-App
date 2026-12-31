import { Outlet } from "react-router-dom";
import { ChannelsProvider } from "./channels/channels-context";
import { WindowsAudioCapture } from "./inputs/WindowsAudioCapture";
import { HostInfoProvider } from "./joining/HostInfoProvider";
import { HealthStatusProvider } from "./layout/HealthStatusProvider";
import { PermissionsProvider } from "./recording-setup/PermissionsProvider";
import { RecordingSetupModal } from "./recording-setup/RecordingSetupModal";
import { UpdatesProvider } from "./settings/UpdatesProvider";

export function HostLayout() {
	return (
		<HostInfoProvider>
			<UpdatesProvider>
				<WindowsAudioCapture />
				<PermissionsProvider>
					<ChannelsProvider>
						<HealthStatusProvider>
							<div className="flex h-dvh flex-col bg-surface">
								<div className="min-h-0 flex-1">
									<Outlet />
								</div>
							</div>
							<RecordingSetupModal />
						</HealthStatusProvider>
					</ChannelsProvider>
				</PermissionsProvider>
			</UpdatesProvider>
		</HostInfoProvider>
	);
}
