import type { Diagnostics } from "@discofish/protocol";
import type { WebSocketServer } from "ws";
import { encodeControlMessage } from "../../../shared/listener-messages";
import { sendSnapshot, sendStateChange } from "./backpressure";
import { coalesce } from "./coalesce";
import type { ListenerSettings } from "./listener-settings";
import { streamsMessage } from "./serialization";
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
		const payload = streamsMessage(state);
		for (const client of listeners.clients) sendSnapshot(client, payload);
	}

	const listenerCount = coalesce(streamList, STREAMS_BROADCAST_DELAY_MS);

	return {
		sendToAll,
		streamList,
		scheduleListenerCount: listenerCount.schedule,
		cancelScheduled: listenerCount.cancel,
		error(code: string, message: string) {
			diagnostics.record("host.error");
			sendToAll(encodeControlMessage({ type: "server_error", code, message }));
		},
		greeting(): string[] {
			return [streamsMessage(state), settings.message];
		},
	};
}
