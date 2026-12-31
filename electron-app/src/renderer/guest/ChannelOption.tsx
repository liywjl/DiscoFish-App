import { type CSSProperties, memo } from "react";
import { getChannelAppearance } from "../../shared/channel-colours";
import type { ChannelInfo } from "../../shared/listener-messages";
import { ChannelArtwork } from "../themes/ChannelArtwork";
import { ToggleChip } from "../ui/ToggleChip";
import { pluralize } from "../ui/utils";
import { AudioVisualizer } from "./AudioVisualizer";

const OPTION_TITLE =
	"block truncate font-display text-base font-semibold leading-snug tracking-tight text-on-surface";
const OPTION_DETAIL =
	"mt-0.5 flex min-w-0 items-center gap-1 font-sans text-sm leading-snug text-on-surface-variant";

interface ChannelOptionProps {
	channel: ChannelInfo;
	selected: boolean;
	playing: boolean;
	animatedThemes: boolean;
	getAnalyser: () => AnalyserNode | null;
	onSelect: (channelId: string) => void;
}

export const ChannelOption = memo(function ChannelOption({
	channel,
	selected,
	playing,
	animatedThemes,
	getAnalyser,
	onSelect,
}: ChannelOptionProps) {
	const colour = getChannelAppearance(channel);
	const inputs =
		channel.inputs.length > 0 ? channel.inputs.join(", ") : "No audio yet";
	const channelColour = { "--channel": colour.value } as CSSProperties;

	return (
		<ToggleChip
			pressed={selected}
			onClick={() => onSelect(channel.id)}
			className="listen-option"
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
				<span className={OPTION_TITLE} title={channel.name}>
					{channel.name}
				</span>
				<span className={OPTION_DETAIL}>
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
