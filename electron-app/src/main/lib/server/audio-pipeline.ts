import type { Diagnostics } from "@discofish/protocol";
import type { TimelineKind } from "../../../shared/timeline-protocol";
import type { AudioProcessing } from "./audio-processing";
import { createAudioRouter } from "./audio-router";
import type { StreamChannelIndex } from "./channel-map";
import { createDebugTones } from "./debug-tone-session";
import { ListenerSessions } from "./listener-sessions";
import { PerfMetrics } from "./perf-metrics";
import type { ServerState } from "./state-types";
import { createStreamRegistry } from "./stream-registry";
import { TimelineEncoders } from "./timeline-encoders";
import { createTimelineFanout } from "./timeline-fanout";

type AudioPipelineDeps = {
	state: ServerState;
	channelIndex: StreamChannelIndex;
	audioProcessing: AudioProcessing;
	diagnostics: Diagnostics;
	platform: NodeJS.Platform;
	broadcastStreamList(): void;
};

export function createAudioPipeline({
	state,
	channelIndex,
	audioProcessing,
	diagnostics,
	platform,
	broadcastStreamList,
}: AudioPipelineDeps) {
	const frameCounters = state.timelineFrameCounters;
	const encoders = new TimelineEncoders(() => audioProcessing.createEncoder());
	const sessions = new ListenerSessions(
		(kind: TimelineKind, id: string) => {
			if (kind === "channel") return state.channels.get(id)?.clients;
			return state.streams.get(id)?.clients;
		},
		// What it holds would play as a blip for the next listener, however old.
		(timelineKey) => encoders.release(timelineKey),
	);
	const metrics = new PerfMetrics(platform);
	const fanout = createTimelineFanout({
		frameCounters,
		encoders,
		sessions,
		metrics,
		diagnostics,
	});
	const debugTones = createDebugTones({ sessions, fanout, frameCounters });
	const router = createAudioRouter({
		streams: state.streams,
		channelIndex,
		fanout,
		metrics,
		diagnostics,
		mix: audioProcessing.mix,
	});
	const streams = createStreamRegistry({
		state,
		sessions,
		router,
		encoders,
		diagnostics,
		broadcastStreamList,
	});

	return {
		sessions,
		encoders,
		metrics,
		debugTones,
		router,
		streams,
		resources() {
			return {
				trackedClients: sessions.size,
				streams: state.streams.size,
				channels: state.channels.size,
				...router.resources(),
				debugToneTimers: debugTones.activeCount,
				timelineCounters: frameCounters.size,
			};
		},
		stop() {
			metrics.stop();
			debugTones.stopAll();
			fanout.stop();
			encoders.releaseAll();
			router.reset();
		},
	};
}
