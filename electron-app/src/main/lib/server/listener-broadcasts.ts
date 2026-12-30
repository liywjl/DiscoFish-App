import type { Diagnostics } from "@discofish/protocol";
import type { WebSocketServer } from "ws";
import type { StreamsMessage } from "../types";
import { AUDIO_CONFIG } from "./audio-config";
import { sendStateChange } from "./backpressure";
import { coalesce } from "./coalesce";
import type { ListenerSettings } from "./listener-settings";
import { broadcastStreams, listChannels, listStreams } from "./serialization";
import type { ServerState } from "./state-types";

const STREAMS_BROADCAST_DELAY_MS = 100;

type ListenerBroadcastDeps = {
	listeners: WebSocketServer;
	state: Pick<ServerState, "streams" | "channels">;
	settings: Pick<ListenerSettings, "message">;
	diagnostics: Diagnostics;
};

export function createListenerBroadcasts({
	listeners,
	state,
	settings,
	diagnostics,
}: ListenerBroadcastDeps) {
	function sendToAll(payload: string) {
		for (const client of listeners.clients) sendStateChange(client, payload);
	}

	function streamList() {
		broadcastStreams(listeners, state.streams, state.channels, AUDIO_CONFIG);
	}

	const listenerCount = coalesce(streamList, STREAMS_BROADCAST_DELAY_MS);

	return {
		sendToAll,
		streamList,
		scheduleListenerCount: listenerCount.schedule,
		cancelScheduled: listenerCount.cancel,
		error(code: string, message: string) {
			diagnostics.record("host.error");
			sendToAll(JSON.stringify({ type: "server_error", code, message }));
		},
		greeting(): string[] {
			const streams: StreamsMessage = {
				type: "streams",
				streams: listStreams(state.streams),
				channels: listChannels(state.channels, state.streams),
				config: AUDIO_CONFIG,
			};
			return [JSON.stringify(streams), settings.message];
		},
	};
}
