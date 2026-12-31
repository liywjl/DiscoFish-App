import type { ChannelInput } from "../../shared/channel-input";
import type { AudioLevelsRef } from "../hooks/useChannelAudioLevels";
import { channelFrequencyBands } from "../lib/channel-bands";
import { LiveFrequencyVisualizer } from "./FrequencyVisualizer";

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
		<LiveFrequencyVisualizer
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
