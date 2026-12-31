import type { MixSources } from "./mix/channel-mix";
import { mixSamples } from "./mix/mix-samples";
import { TimelineOpusEncoder } from "./opus-encoder";

export interface AudioPacketEncoder {
	readonly ready: boolean;
	encodePacket(samples: Float32Array): Buffer | null;
	destroy(): void;
}

export interface AudioProcessing {
	createEncoder(): AudioPacketEncoder;
	mix: MixSources;
}

export const defaultAudioProcessing: AudioProcessing = {
	createEncoder: () => new TimelineOpusEncoder(),
	mix: mixSamples,
};
