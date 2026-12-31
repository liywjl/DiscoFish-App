import type { ControlMessage } from "../../../shared/listener-messages";
import type { ClockSyncSample } from "../../../shared/timeline-clock";
import type { TimelineAudioMetadata } from "../../../shared/timeline-protocol";

export type StreamEvent =
	| { type: "open" }
	| { type: "control"; message: ControlMessage }
	| { type: "clock_sample"; sample: ClockSyncSample }
	| { type: "audio"; audio: ArrayBuffer; metadata?: TimelineAudioMetadata }
	| { type: "codec_failed"; reason: string }
	| { type: "closed"; code: number }
	| { type: "error" }
	| { type: "transport_failed" };

export type StreamCommand =
	| {
			type: "connect";
			connectionId: number;
			url: string;
			pageTimeOrigin: number;
	  }
	| { type: "send"; connectionId: number; message: string }
	| { type: "stop_decoding"; connectionId: number }
	| { type: "close"; connectionId: number };

export interface StreamEnvelope {
	connectionId: number;
	event: StreamEvent;
}

type TimeSource = Pick<Performance, "now" | "timeOrigin">;

export function transferablesOf(event: StreamEvent): Transferable[] {
	return event.type === "audio" ? [event.audio] : [];
}

export function createPageClock(
	pageTimeOrigin: number,
	workerTime: TimeSource,
): () => number {
	const offsetMs = workerTime.timeOrigin - pageTimeOrigin;
	return () => workerTime.now() + offsetMs;
}
