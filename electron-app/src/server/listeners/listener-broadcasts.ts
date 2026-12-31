import type { Diagnostics } from "@discofish/protocol";
import type { WebSocketServer } from "ws";
import { encodeControlMessage } from "../../shared/listener-messages";
import { channelsMessage } from "../channels/channel-list";
import type { ServerState } from "../server-state";
import { sendSnapshot, sendStateChange } from "./backpressure";
import { coalesce } from "./coalesce";
import type { ListenerSettings } from "./listener-settings";

const CHANNELS_BROADCAST_DELAY_MS = 100;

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

	function channelList() {
		const payload = channelsMessage(state);
		for (const client of listeners.clients) sendSnapshot(client, payload);
	}

	const listenerCount = coalesce(channelList, CHANNELS_BROADCAST_DELAY_MS);

	return {
		sendToAll,
		channelList,
		scheduleListenerCount: listenerCount.schedule,
		cancelScheduled: listenerCount.cancel,
		error(code: string, message: string) {
			diagnostics.record("host.error");
			sendToAll(encodeControlMessage({ type: "server_error", code, message }));
		},
		greeting(): string[] {
			return [channelsMessage(state), settings.message];
		},
	};
}
