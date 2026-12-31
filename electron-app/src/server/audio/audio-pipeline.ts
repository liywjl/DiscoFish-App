import type { Diagnostics } from "@discofish/protocol";
import type { StreamChannelIndex } from "../channels/channel-map";
import { ListenerSessions } from "../listeners/listener-sessions";
import { PerfMetrics } from "../monitoring/perf-metrics";
import { createStreamRegistry } from "../recorder/stream-registry";
import type { ServerState } from "../server-state";
import type { AudioProcessing } from "./audio-processing";
import { createAudioRouter } from "./audio-router";
import { createDebugTones } from "./debug-tone-session";
import { TimelineEncoders } from "./timeline/timeline-encoders";
import { createTimelineFanout } from "./timeline/timeline-fanout";

type AudioPipelineDeps = {
	state: ServerState;
	channelIndex: StreamChannelIndex;
	audioProcessing: AudioProcessing;
	diagnostics: Diagnostics;
	platform: NodeJS.Platform;
	broadcastChannelList(): void;
};

export function createAudioPipeline({
	state,
	channelIndex,
	audioProcessing,
	diagnostics,
	platform,
	broadcastChannelList,
}: AudioPipelineDeps) {
	const encoders = new TimelineEncoders(() => audioProcessing.createEncoder());
	const sessions = new ListenerSessions(
		(channelId) => state.channels.get(channelId),
		// What it holds would play as a blip for the next listener, however old.
		(timelineKey) => encoders.release(timelineKey),
	);
	const metrics = new PerfMetrics(platform);
	const fanout = createTimelineFanout({
		encoders,
		sessions,
		metrics,
		diagnostics,
	});
	const debugTones = createDebugTones({ sessions, fanout });
	const router = createAudioRouter({
		streams: state.streams,
		channelIndex,
		fanout,
		metrics,
		diagnostics,
		mix: audioProcessing.mix,
	});
	const streams = createStreamRegistry({
		streams: state.streams,
		router,
		encoders,
		diagnostics,
		broadcastChannelList,
	});

	return {
		sessions,
		encoders,
		fanout,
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
				timelineCounters: fanout.timelineCount,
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
