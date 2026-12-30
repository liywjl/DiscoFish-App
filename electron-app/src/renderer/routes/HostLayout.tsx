import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { HealthStatusProvider } from "../components/HealthStatusProvider";
import { PermissionsProvider } from "../components/PermissionsProvider";
import { RecordingSetupModal } from "../components/RecordingSetupModal";
import { UpdatesProvider } from "../components/UpdatesProvider";
import { WindowsAudioCapture } from "../components/WindowsAudioCapture";
import { ChannelsProvider } from "../lib/channels-context";

export function HostLayout() {
	return (
		<UpdatesProvider>
			<WindowsAudioCapture />
			<PermissionsProvider>
				<ChannelsProvider>
					<HealthStatusProvider>
						<div className="flex h-dvh flex-col bg-surface">
							<div className="min-h-0 flex-1">
								<Suspense
									fallback={<div className="p-6 text-on-surface">Loading…</div>}
								>
									<Outlet />
								</Suspense>
							</div>
						</div>
						<RecordingSetupModal />
					</HealthStatusProvider>
				</ChannelsProvider>
			</PermissionsProvider>
		</UpdatesProvider>
	);
}
