import { type PcmFormat, scheduleInterleavedPcm } from "./pcm-playback";

export interface SourceScheduler {
	readonly activeCount: number;
	schedule(samples: Float32Array, format: PcmFormat, startTime: number): number;
	stopAll(): void;
	stopAllAt(time: number): void;
}

function silence(source: AudioScheduledSourceNode, stop: () => void) {
	try {
		source.onended = null;
		stop();
	} catch {
		// Source may have already ended or been stopped — ignore.
	}
}

export function createSourceScheduler(
	ctx: BaseAudioContext,
	destination: AudioNode,
): SourceScheduler {
	const sources = new Set<AudioScheduledSourceNode>();

	function stopEach(stop: (source: AudioScheduledSourceNode) => void) {
		for (const source of sources) silence(source, () => stop(source));
		sources.clear();
	}

	return {
		get activeCount() {
			return sources.size;
		},
		schedule(samples, format, startTime) {
			return scheduleInterleavedPcm({
				ctx,
				samples,
				format,
				destination,
				sources,
				startTime,
			});
		},
		stopAll() {
			stopEach((source) => {
				source.stop();
				source.disconnect();
			});
		},
		stopAllAt(time) {
			stopEach((source) => source.stop(time));
		},
	};
}
