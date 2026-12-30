import { memo, useState } from "react";
import { getChannelAppearance } from "../../shared/channel-colours";
import type { AudioLevelsRef } from "../hooks/useChannelAudioLevels";
import { channelAccentBorder } from "../lib/channel-accent";
import type { Channel, InputOption } from "../lib/types";
import { useChannelActions } from "../lib/use-channels-context";
import { pluralize } from "../lib/utils";
import { ChannelMeter } from "./ChannelMeter";
import { ChannelInputs } from "./channel-card/ChannelInputs";
import { ChannelNameInput } from "./channel-card/ChannelNameInput";
import { ChannelThemePicker } from "./channel-theme/ChannelThemePicker";
import { InputSelectionModal } from "./InputSelectionModal";
import { MaterialIcon } from "./MaterialIcon";
import { OverflowModal } from "./OverflowModal";

export interface ChannelCardProps {
	channel: Channel;
	availableInputs: InputOption[];
	isLoadingInputs?: boolean;
	levels: AudioLevelsRef;
}

type ChannelDialog = "inputs" | "overflow" | "theme";

const CARD =
	"channel-host-card group/card relative rounded-xl border p-3 transition-colors";
const CARD_WITH_INPUTS = "border-white/10 bg-surface-container-high/95";
const CARD_WITHOUT_INPUTS = "border-primary/25 bg-surface-container-high/80";
const REMOVE_CHANNEL_BUTTON =
	"absolute -right-2 -top-2 z-10 hidden h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm transition-colors hover:bg-rose-500 group-hover/card:flex group-focus-within/card:flex";
const LISTENER_COUNT =
	"channel-host-listeners flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/20 bg-surface-lowest/60 px-2 py-1.5";

export const ChannelCard = memo(function ChannelCard({
	channel,
	availableInputs,
	isLoadingInputs,
	levels,
}: ChannelCardProps) {
	const {
		setInputDevice,
		addMicrophone,
		setChannelTheme,
		removeChannel,
		renameChannel,
		addInput,
		refreshInputs,
		removeInput,
	} = useChannelActions();
	const [dialog, setDialog] = useState<ChannelDialog | null>(null);
	const closeDialog = () => setDialog(null);
	const rename = (name: string) => renameChannel(channel.id, name);
	const removeChannelInput = (sourceId: string) =>
		removeInput(channel.id, sourceId);
	const hasInputs = channel.inputs.length > 0;
	const colour = getChannelAppearance(channel);

	return (
		<div
			className={`${CARD} ${hasInputs ? CARD_WITH_INPUTS : CARD_WITHOUT_INPUTS}`}
			data-testid="channel-card"
			style={channelAccentBorder(colour.value)}
		>
			<button
				type="button"
				onClick={() => removeChannel(channel.id)}
				className={REMOVE_CHANNEL_BUTTON}
				aria-label="Remove channel"
				data-testid="remove-channel-button"
			>
				<MaterialIcon name="close" className="!text-sm !leading-none" />
			</button>

			<div className="channel-host-row">
				<div
					className="flex w-16 shrink-0 items-center justify-center"
					data-testid="channel-visualizer-section"
				>
					<ChannelMeter
						inputs={channel.inputs}
						levels={levels}
						width={40}
						height={32}
						barColor={colour.value}
					/>
				</div>

				<div
					className="channel-host-name min-w-0"
					data-testid="channel-name-section"
				>
					<ChannelNameInput name={channel.name} onRename={rename} />
				</div>

				<ChannelInputs
					inputs={channel.inputs}
					onSelectInputs={() => {
						refreshInputs();
						setDialog("inputs");
					}}
					onShowAllInputs={() => setDialog("overflow")}
					onRemoveInput={removeChannelInput}
				/>

				<button
					type="button"
					className="channel-theme-trigger"
					style={{ color: colour.value }}
					title={`Change theme: ${colour.name}`}
					aria-label={`Theme for ${channel.name}: ${colour.name}`}
					onClick={() => setDialog("theme")}
				>
					<MaterialIcon name="palette" className="text-xl" />
				</button>

				<div
					className={LISTENER_COUNT}
					data-testid="listeners-count"
					role="img"
					aria-label={`${channel.listeners} ${pluralize(channel.listeners, "listener")}`}
				>
					<MaterialIcon
						name="headphones"
						className="text-base text-secondary"
					/>
					<span className="text-sm font-medium tabular-nums text-on-surface">
						{channel.listeners}
					</span>
				</div>
			</div>

			{dialog === "theme" && (
				<ChannelThemePicker
					channel={channel}
					onSelectTheme={(themeId) => setChannelTheme(channel.id, themeId)}
					onClose={closeDialog}
				/>
			)}

			{dialog === "inputs" && (
				<InputSelectionModal
					onAddMicrophone={(device, inputChannel) =>
						addMicrophone(channel.id, device, inputChannel)
					}
					onClose={closeDialog}
					availableInputs={availableInputs}
					selectedInputs={channel.inputs.map(
						(input) => input.sourceId ?? input.streamId,
					)}
					selectedDetails={channel.inputs}
					onSetInputDevice={(sourceId, device, pair) =>
						setInputDevice(channel.id, sourceId, device, pair)
					}
					onAddInput={(sourceId) => addInput(channel.id, sourceId)}
					onRemoveInput={removeChannelInput}
					isLoading={isLoadingInputs}
				/>
			)}

			{dialog === "overflow" && (
				<OverflowModal
					onClose={closeDialog}
					inputs={channel.inputs}
					onRemoveInput={removeChannelInput}
					channelName={channel.name}
					onRenameChannel={rename}
				/>
			)}
		</div>
	);
});
