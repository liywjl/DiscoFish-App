import { mixSamples } from "./channelMixer";
import { TimelineOpusEncoder } from "./opus-encoder";

export interface AudioPacketEncoder {
	readonly ready: boolean;
	encodePacket(samples: Float32Array): Buffer | null;
	destroy(): void;
}

export interface AudioProcessing {
	createEncoder(): AudioPacketEncoder;
	mix(sources: Float32Array[]): Float32Array;
}

export const defaultAudioProcessing: AudioProcessing = {
	createEncoder: () => new TimelineOpusEncoder(),
	mix: mixSamples,
};
