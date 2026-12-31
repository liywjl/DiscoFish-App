import { NetworkSetupHelp } from "../joining/NetworkSetupHelp";
import { StepCard } from "../joining/StepCard";
import { useHostInfo } from "../joining/useHostInfo";

export function ConnectStep() {
	const { info: hostInfo, isLoaded: isHostInfoLoaded } = useHostInfo();
	const hostIp = hostInfo?.ip ?? "";
	const isLoadingHostIp = !isHostInfoLoaded;
	const hostIpPlaceholder = isLoadingHostIp ? "Loading…" : "Unavailable";

	return (
		<StepCard
			n={2}
			accent="amber"
			icon="language"
			title="Choose your connection"
			data-testid="step-connect-wifi"
		>
			<div className="flex flex-col items-center gap-2 text-center">
				<span className="text-sm text-on-surface-variant">
					Browser: join your computer’s local network. App: connect over the
					internet.
				</span>
				<NetworkSetupHelp />
				<span
					role="status"
					aria-label="Local network address"
					aria-busy={isLoadingHostIp}
					className="min-w-[15ch] max-w-full truncate rounded-md bg-surface-lowest/70 px-2 py-1 text-xs font-mono text-on-surface"
				>
					{hostIp || hostIpPlaceholder}
				</span>
			</div>
		</StepCard>
	);
}
