import express from "express";
import type { ChannelSnapshot } from "../../shared/host-payloads";
import { encodeControlMessage } from "../../shared/listener-messages";
import type { AudioRouter } from "../audio/audio-router";
import type { TimelineFanout } from "../audio/timeline/timeline-fanout";
import { errorMessage } from "../http/request-errors";
import { sendStateChange } from "../listeners/backpressure";
import type { ListenerSessions } from "../listeners/listener-sessions";
import type { Recorder } from "../recorder/recorder";
import type { ChannelState, ServerState } from "../server-state";
import { applyChannelCommand } from "./channel-command";
import { streamIdsOf } from "./channel-inputs";
import { describeForHost, listForListeners, listStreams } from "./channel-list";

function channelRemovedMessage(channelId: string): string {
	return encodeControlMessage({
		type: "server_error",
		code: "channel_removed",
		message: "The host removed this channel. Pick another channel.",
		channelId,
	});
}

type ChannelRouteDeps = {
	state: ServerState;
	sessions: Pick<ListenerSessions, "detach" | "listeningCount">;
	fanout: Pick<TimelineFanout, "retire">;
	router: Pick<AudioRouter, "pruneMixers">;
	recorder: Pick<Recorder, "stopCaptureIfUnused">;
	broadcastChannelList(): void;
};

export function channelRoutes({
	state,
	sessions,
	fanout,
	router: audioRouter,
	recorder,
	broadcastChannelList,
}: ChannelRouteDeps): express.Router {
	const router = express.Router();

	function retireChannel(channel: ChannelState) {
		for (const streamId of streamIdsOf(channel))
			recorder.stopCaptureIfUnused(streamId);
		const removed = channelRemovedMessage(channel.id);
		for (const client of [...channel.clients]) {
			sessions.detach(client);
			sendStateChange(client, removed);
		}
		fanout.retire("channel", channel.id);
		audioRouter.pruneMixers();
	}

	router.get("/streams", (_req, res) => {
		res.json({ streams: listStreams(state.streams) });
	});

	router.get("/channels", (_req, res) => {
		const snapshot: ChannelSnapshot = {
			listenerCount: sessions.listeningCount(),
			channels: Array.from(state.channels.values(), describeForHost),
		};
		res.json(snapshot);
	});

	router.post("/channel-command", (req, res) => {
		let removed: ChannelState | undefined;
		try {
			removed = applyChannelCommand(state.channels, req.body).removed;
		} catch (error) {
			res.status(400).json({
				error: errorMessage(error, "Invalid channel command"),
				code: "INVALID_CHANNEL_COMMAND",
			});
			return;
		}
		if (removed) retireChannel(removed);
		broadcastChannelList();
		res.json({ ok: true, channels: listForListeners(state) });
	});

	return router;
}
