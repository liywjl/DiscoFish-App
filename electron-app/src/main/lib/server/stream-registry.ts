import type { Diagnostics } from "@discofish/protocol";
import { encodeControlMessage } from "../../../shared/listener-messages";
import type { AudioRouter } from "./audio-router";
import { sendStateChange } from "./backpressure";
import type { JsonRecord } from "./json-record";
import type { ListenerSessions } from "./listener-sessions";
import type { ServerState } from "./state-types";
import { getTimelineKey, resetTimelineCounter } from "./timeline";
import type { TimelineEncoders } from "./timeline-encoders";

type StreamRegistryDeps = {
	state: Pick<ServerState, "streams" | "timelineFrameCounters">;
	sessions: Pick<ListenerSessions, "detach">;
	router: Pick<AudioRouter, "forgetStream" | "reset">;
	encoders: Pick<TimelineEncoders, "release" | "releaseAll">;
	diagnostics: Diagnostics;
	broadcastStreamList(): void;
};

export type StreamRegistry = {
	register(message: JsonRecord): void;
	stop(streamId: string): void;
	endAll(): void;
};

export function createStreamRegistry({
	state,
	sessions,
	router,
	encoders,
	diagnostics,
	broadcastStreamList,
}: StreamRegistryDeps): StreamRegistry {
	function endStream(streamId: string): boolean {
		const stream = state.streams.get(streamId);
		if (!stream) return false;
		const ended = encodeControlMessage({ type: "stream_ended", streamId });
		for (const client of [...stream.clients]) {
			sendStateChange(client, ended);
			sessions.detach(client);
		}
		state.streams.delete(streamId);
		router.forgetStream(streamId);
		resetTimelineCounter(state.timelineFrameCounters, "stream", streamId);
		encoders.release(getTimelineKey("stream", streamId));
		return true;
	}

	return {
		register(message) {
			const { streamId } = message;
			if (typeof streamId !== "string" || !streamId) return;
			if (state.streams.has(streamId)) return;
			state.streams.set(streamId, {
				id: streamId,
				appPid: Number(message.appPid),
				appName: String(message.appName || "Unknown"),
				clients: new Set(),
			});
			diagnostics.record("capture.started", { streams: state.streams.size });
			broadcastStreamList();
		},
		stop(streamId) {
			if (!endStream(streamId)) return;
			diagnostics.record("capture.stopped", { streams: state.streams.size });
			broadcastStreamList();
		},
		endAll() {
			for (const streamId of [...state.streams.keys()]) endStream(streamId);
			router.reset();
			encoders.releaseAll();
			broadcastStreamList();
		},
	};
}
