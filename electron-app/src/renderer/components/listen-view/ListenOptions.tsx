import type {
	ChannelInfo,
	StreamInfo,
} from "../../../shared/listener-messages";
import { ChannelOption } from "./ChannelOption";
import { NoChannelsMessage } from "./NoChannelsMessage";
import { StreamOption } from "./StreamOption";

interface ListenOptionsProps {
	channels: ChannelInfo[];
	streams: StreamInfo[];
	currentChannelId: string | null;
	currentStreamId: string | null;
	isPlaying: boolean;
	animatedThemes: boolean;
	getAnalyser: () => AnalyserNode | null;
	onSelectChannel: (channelId: string) => void;
	onSelectStream: (streamId: string) => void;
}

const OPTIONS_LIST = "space-y-3 pb-3";

export function ListenOptions({
	channels,
	streams,
	currentChannelId,
	currentStreamId,
	isPlaying,
	animatedThemes,
	getAnalyser,
	onSelectChannel,
	onSelectStream,
}: ListenOptionsProps) {
	if (channels.length > 0)
		return (
			<div className={OPTIONS_LIST} data-testid="channels-list">
				{channels.map((channel, index) => {
					const selected = channel.id === currentChannelId;
					return (
						<ChannelOption
							key={channel.id}
							channel={channel}
							index={index}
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
	if (streams.length > 0)
		return (
			<div className={OPTIONS_LIST} data-testid="channels-list">
				{streams.map((stream) => {
					const selected = stream.id === currentStreamId;
					return (
						<StreamOption
							key={stream.id}
							stream={stream}
							selected={selected}
							playing={selected && isPlaying}
							getAnalyser={getAnalyser}
							onSelect={onSelectStream}
						/>
					);
				})}
			</div>
		);
	return <NoChannelsMessage />;
}
