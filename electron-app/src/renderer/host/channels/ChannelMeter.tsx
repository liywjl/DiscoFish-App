import type { ChannelInput } from "../../../shared/channel-input";
import { channelFrequencyBands } from "./channel-bands";
import { FrequencyVisualizer } from "./FrequencyVisualizer";
import type { AudioLevelsRef } from "./useChannelAudioLevels";

interface ChannelMeterProps {
	inputs: ChannelInput[];
	levels: AudioLevelsRef;
	width: number;
	height: number;
	barColor?: string;
}

export function ChannelMeter({
	inputs,
	levels,
	width,
	height,
	barColor,
}: ChannelMeterProps) {
	return (
		<FrequencyVisualizer
			readBands={() =>
				channelFrequencyBands(
					inputs,
					levels.current.streamFrequencyBands,
					levels.current.streamLevels,
				)
			}
			width={width}
			height={height}
			barColor={barColor}
		/>
	);
}
