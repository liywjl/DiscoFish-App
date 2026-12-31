import type { ChannelInfo } from "../../shared/listener-messages";
import { ChannelOption } from "./ChannelOption";
import { NoChannelsMessage } from "./NoChannelsMessage";

interface ChannelListProps {
	channels: ChannelInfo[];
	currentChannelId: string | null;
	isPlaying: boolean;
	animatedThemes: boolean;
	getAnalyser: () => AnalyserNode | null;
	onSelectChannel: (channelId: string) => void;
}

export function ChannelList({
	channels,
	currentChannelId,
	isPlaying,
	animatedThemes,
	getAnalyser,
	onSelectChannel,
}: ChannelListProps) {
	if (channels.length === 0) return <NoChannelsMessage />;
	return (
		<div className="space-y-3 pb-3" data-testid="channels-list">
			{channels.map((channel) => {
				const selected = channel.id === currentChannelId;
				return (
					<ChannelOption
						key={channel.id}
						channel={channel}
						selected={selected}
						playing={selected && isPlaying}
						animatedThemes={animatedThemes}
						getAnalyser={getAnalyser}
						onSelect={onSelectChannel}
					/>
				);
			})}
		</div>
	);
}
