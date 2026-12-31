import type { Diagnostics } from "@discofish/protocol";
import type { AudioRouter } from "./audio-router";
import type { JsonRecord } from "./json-record";
import type { ServerState } from "./state-types";
import type { TimelineEncoders } from "./timeline-encoders";

type StreamRegistryDeps = {
	streams: ServerState["streams"];
	router: Pick<AudioRouter, "forgetStream" | "reset">;
	encoders: Pick<TimelineEncoders, "releaseAll">;
	diagnostics: Diagnostics;
	broadcastChannelList(): void;
};

export type StreamRegistry = {
	register(message: JsonRecord): void;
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
		register(message) {
			const { streamId } = message;
			if (typeof streamId !== "string" || !streamId) return;
			if (streams.has(streamId)) return;
			streams.set(streamId, {
				id: streamId,
				appPid: Number(message.appPid),
				appName: String(message.appName || "Unknown"),
			});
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
