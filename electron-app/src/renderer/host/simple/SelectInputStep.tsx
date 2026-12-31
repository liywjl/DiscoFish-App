import { useState } from "react";
import { ChannelMeter } from "../channels/ChannelMeter";
import type { Channel } from "../channels/channel-types";
import {
	useChannelActions,
	useChannelsState,
} from "../channels/use-channels-context";
import { useChannelAudioLevels } from "../channels/useChannelAudioLevels";
import { ChannelInputsDialog } from "../inputs/ChannelInputsDialog";
import { InputAvatar } from "../inputs/InputAvatar";
import { RemoveInputBadge } from "../inputs/RemoveInputBadge";
import { StepCard } from "../joining/StepCard";
import { useDelayedBusy } from "../requests/useDelayedBusy";

const MAX_VISIBLE_INPUTS = 3;
const SPINNER_DELAY_MS = 200;

const OVERFLOW_COUNT =
	"flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-outline-variant/20 bg-surface-lowest text-xs font-semibold text-on-surface-variant";

export function SelectInputStep({ channel }: { channel: Channel }) {
	const { isLoadingApps } = useChannelsState();
	const { refreshApps, removeInput } = useChannelActions();
	const levels = useChannelAudioLevels();
	const [isPicking, setIsPicking] = useState(false);
	const isSpinnerDue = useDelayedBusy(isLoadingApps, SPINNER_DELAY_MS);

	const hasInputs = channel.inputs.length > 0;
	const showSpinner = !hasInputs && isSpinnerDue;
	const showPrompt = !hasInputs && !showSpinner;
	const visibleInputs = channel.inputs.slice(0, MAX_VISIBLE_INPUTS);
	const overflowCount = channel.inputs.length - visibleInputs.length;

	return (
		<>
			<StepCard
				n={1}
				accent="primary"
				icon="input"
				title="Select input"
				onClick={() => {
					refreshApps();
					setIsPicking(true);
				}}
				data-testid="step-select-input"
			>
				{showSpinner && (
					<div
						className="flex flex-col items-center gap-2 py-2 text-center"
						data-testid="inputs-loading"
					>
						<div className="h-6 w-6 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
						<span className="text-sm text-on-surface-variant">
							Finding apps and windows…
						</span>
					</div>
				)}
				{showPrompt && (
					<div className="flex flex-col items-center gap-2 py-2 text-center">
						<span className="text-sm text-on-surface-variant">
							Choose audio to broadcast
						</span>
						<span className="text-xs text-primary font-semibold uppercase tracking-widest">
							Tap to choose
						</span>
					</div>
				)}
				{hasInputs && (
					<div className="flex flex-col items-center gap-3">
						<div className="flex items-center justify-center gap-2 flex-wrap">
							{visibleInputs.map((input) => (
								<div
									key={input.streamId}
									className="relative"
									title={input.name}
								>
									<InputAvatar
										name={input.name}
										icon={input.icon}
										className="flex h-8 w-8 items-center justify-center overflow-hidden"
									/>
									<RemoveInputBadge
										name={input.name}
										onRemove={() => removeInput(channel.id, input.streamId)}
										revealClassName="group-hover:opacity-100"
									/>
								</div>
							))}
							{overflowCount > 0 ? (
								<div className={OVERFLOW_COUNT}>+{overflowCount}</div>
							) : null}
						</div>
						<ChannelMeter
							inputs={channel.inputs}
							levels={levels}
							width={120}
							height={32}
						/>
					</div>
				)}
			</StepCard>

			{isPicking && (
				<ChannelInputsDialog
					channel={channel}
					onClose={() => setIsPicking(false)}
				/>
			)}
		</>
	);
}
