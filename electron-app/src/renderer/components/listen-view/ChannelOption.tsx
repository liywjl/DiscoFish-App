import { type CSSProperties, memo } from "react";
import { getChannelAppearance } from "../../../shared/channel-colours";
import type { ChannelInfo } from "../../../shared/listener-messages";
import { pluralize } from "../../lib/utils";
import { AudioVisualizer } from "../AudioVisualizer";
import { ChannelArtwork } from "../channel-theme/ChannelArtwork";
import { ToggleChip } from "../ToggleChip";
import {
	LISTEN_OPTION,
	LISTEN_OPTION_DETAIL,
	LISTEN_OPTION_TITLE,
} from "./option-classes";

interface ChannelOptionProps {
	channel: ChannelInfo;
	index: number;
	selected: boolean;
	playing: boolean;
	animatedThemes: boolean;
	getAnalyser: () => AnalyserNode | null;
	onSelect: (channelId: string) => void;
}

export const ChannelOption = memo(function ChannelOption({
	channel,
	index,
	selected,
	playing,
	animatedThemes,
	getAnalyser,
	onSelect,
}: ChannelOptionProps) {
	const colour = getChannelAppearance(channel, index);
	const inputs =
		channel.inputs.length > 0 ? channel.inputs.join(", ") : "No audio yet";
	const channelColour = { "--channel": colour.value } as CSSProperties;

	return (
		<ToggleChip
			pressed={selected}
			onClick={() => onSelect(channel.id)}
			className={LISTEN_OPTION}
			data-testid="channel-option"
			style={channelColour}
		>
			{animatedThemes && (
				<span
					className="channel-list-artwork"
					role="img"
					aria-label={colour.name}
				>
					<ChannelArtwork theme={colour.theme} />
				</span>
			)}

			<span className="flex min-h-12 min-w-0 flex-1 flex-col justify-center">
				<span className={LISTEN_OPTION_TITLE} title={channel.name}>
					{channel.name}
				</span>
				<span className={LISTEN_OPTION_DETAIL}>
					<span
						className="shrink-0 whitespace-nowrap tabular-nums"
						data-testid="channel-listener-count"
					>
						{channel.listenerCount.toLocaleString()}{" "}
						{pluralize(channel.listenerCount, "listener")}
					</span>
					<span aria-hidden="true">·</span>
					<span className="min-w-0 truncate" title={inputs}>
						{inputs}
					</span>
				</span>
			</span>

			{selected && (
				<AudioVisualizer
					getAnalyser={getAnalyser}
					isActive={playing}
					className="shrink-0 text-[color:var(--channel)]"
				/>
			)}
		</ToggleChip>
	);
});
