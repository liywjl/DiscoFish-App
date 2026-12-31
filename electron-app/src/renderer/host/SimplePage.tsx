import { useEffect } from "react";
import {
	useChannelActions,
	useChannelsState,
} from "./channels/use-channels-context";
import { CapacityNotice } from "./joining/CapacityNotice";
import { JoinTabs } from "./joining/JoinTabs";
import { StepCard } from "./joining/StepCard";
import { ErrorBanner } from "./layout/ErrorBanner";
import { useServerErrors } from "./layout/useServerErrors";
import { UpdateButton } from "./settings/UpdateButton";
import { ConnectStep } from "./simple/ConnectStep";
import { SelectInputStep } from "./simple/SelectInputStep";
import { SimpleHeader } from "./simple/SimpleHeader";

const TAGLINE =
	"flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm md:text-base font-semibold tracking-tight font-headline text-on-surface-variant";

export default function SimplePage() {
	const { channels } = useChannelsState();
	const { ensureChannel } = useChannelActions();
	const { errors, dismiss: dismissError } = useServerErrors();

	useEffect(() => {
		if (channels.length === 0) ensureChannel();
	}, [channels.length, ensureChannel]);

	const channel = channels[0];

	if (!channel) {
		return (
			<div
				className="h-screen bg-surface text-on-surface"
				data-testid="simple-page"
			/>
		);
	}

	return (
		<div
			className="h-full flex flex-col overflow-hidden bg-surface text-on-surface"
			data-testid="simple-page"
		>
			<SimpleHeader listeners={channel.listeners} />

			<ErrorBanner errors={errors} onDismiss={dismissError} />
			<CapacityNotice />

			<div className="simple-content flex-1 min-h-0 no-drag">
				<div className="simple-layout">
					<div className="simple-brand">
						<div className={TAGLINE}>
							<span>Silent disco</span>
							<span className="text-outline-variant/60" aria-hidden="true">
								•
							</span>
							<span>No hardware</span>
							<span className="text-outline-variant/60" aria-hidden="true">
								•
							</span>
							<span>Free forever</span>
						</div>
					</div>

					<div className="simple-steps">
						<SelectInputStep channel={channel} />
						<ConnectStep />
						<StepCard
							n={3}
							accent="tertiary"
							icon="qr_code_2"
							title="Listen on your phone"
							data-testid="step-visit-page"
						>
							<JoinTabs />
						</StepCard>
					</div>
				</div>
			</div>

			<UpdateButton className="shrink-0 px-3 pb-2" />
		</div>
	);
}
