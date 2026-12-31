import type { AudioPacketEncoder } from "../audio-processing";

// Opus prediction state belongs to one timeline; sharing encoders corrupts audio.
// Each encoder is created lazily and can fall back to PCM independently.
export class TimelineEncoders {
	private readonly encoders = new Map<string, AudioPacketEncoder>();

	constructor(private readonly createEncoder: () => AudioPacketEncoder) {}

	encoderFor(timelineKey: string): AudioPacketEncoder {
		let encoder = this.encoders.get(timelineKey);
		if (!encoder) {
			encoder = this.createEncoder();
			this.encoders.set(timelineKey, encoder);
		}
		return encoder;
	}

	isOpusReady(timelineKey: string): boolean {
		return this.encoderFor(timelineKey).ready;
	}

	release(timelineKey: string) {
		this.encoders.get(timelineKey)?.destroy();
		this.encoders.delete(timelineKey);
	}

	releaseAll() {
		for (const encoder of this.encoders.values()) encoder.destroy();
		this.encoders.clear();
	}
}
