import type { Diagnostics } from "@discofish/protocol";
import type { RecorderEvent } from "../../shared/recorder-messages";
import type { AudioRouter } from "../audio/audio-router";
import type { TimelineEncoders } from "../audio/timeline/timeline-encoders";
import type { ServerState } from "../server-state";

type StreamRegistryDeps = {
	streams: ServerState["streams"];
	router: Pick<AudioRouter, "forgetStream" | "reset">;
	encoders: Pick<TimelineEncoders, "releaseAll">;
	diagnostics: Diagnostics;
	broadcastChannelList(): void;
};

type StreamRegistration = Pick<
	Extract<RecorderEvent, { type: "register_stream" }>,
	"streamId" | "appPid" | "appName"
>;

export type StreamRegistry = {
	register(stream: StreamRegistration): void;
	stop(streamId: string): void;
	endAll(): void;
};

export function createStreamRegistry({
	streams,
	router,
	encoders,
	diagnostics,
	broadcastChannelList,
}: StreamRegistryDeps): StreamRegistry {
	function endStream(streamId: string): boolean {
		if (!streams.delete(streamId)) return false;
		router.forgetStream(streamId);
		return true;
	}

	return {
		register({ streamId, appPid, appName }) {
			if (streams.has(streamId)) return;
			streams.set(streamId, { id: streamId, appPid, appName });
			diagnostics.record("capture.started", { streams: streams.size });
			broadcastChannelList();
		},
		stop(streamId) {
			if (!endStream(streamId)) return;
			diagnostics.record("capture.stopped", { streams: streams.size });
			broadcastChannelList();
		},
		endAll() {
			for (const streamId of [...streams.keys()]) endStream(streamId);
			router.reset();
			encoders.releaseAll();
			broadcastChannelList();
		},
	};
}
