import express from "express";
import type { ChannelInput } from "../../../../shared/channel-input";
import type {
	ChannelSnapshot,
	HostChannel,
} from "../../../../shared/host-payloads";
import { encodeControlMessage } from "../../../../shared/listener-messages";
import type { AudioRouter } from "../audio-router";
import { sendStateChange } from "../backpressure";
import { applyChannelCommand } from "../channel-command";
import {
	applyChannelDiff,
	type ChannelDiffEffects,
	diffChannels,
	readChannelList,
} from "../channel-store";
import type { HelperLink } from "../helper-connection";
import type { ListenerSessions } from "../listener-sessions";
import { errorMessage } from "../request-errors";
import { listChannels, listStreams } from "../serialization";
import type { ChannelState, ServerState } from "../state-types";
import { getTimelineKey, resetTimelineCounter } from "../timeline";
import type { TimelineEncoders } from "../timeline-encoders";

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
	encoders: Pick<TimelineEncoders, "release">;
	router: Pick<AudioRouter, "pruneMixers">;
	helper: Pick<HelperLink, "stopCaptureIfUnused">;
	broadcastChannelList(): void;
};

export function channelRoutes({
	state,
	sessions,
	encoders,
	router: audioRouter,
	helper,
	broadcastChannelList,
}: ChannelRouteDeps): express.Router {
	const router = express.Router();

	function describeInput(
		channel: ChannelState,
		streamId: string,
		index: number,
	): ChannelInput {
		const saved = channel.inputDetails?.find(
			(input) => input.streamId === streamId,
		);
		if (saved) return saved;
		const stream = state.streams.get(streamId);
		const window = state.windowsCache.find(
			(candidate) => `window_${candidate.windowID}` === streamId,
		);
		return {
			streamId,
			name: stream?.appName ?? channel.inputs[index] ?? "Unknown input",
			pid: stream?.appPid ?? window?.ownerPID ?? 0,
			icon: window?.icon,
		};
	}

	function describeChannel(channel: ChannelState): HostChannel {
		return {
			id: channel.id,
			name: channel.name,
			color: channel.color,
			theme: channel.theme,
			listenerCount: channel.clients.size,
			inputs: channel.inputs,
			streamIds: channel.streamIds,
			inputDetails: channel.streamIds.map((streamId, index) =>
				describeInput(channel, streamId, index),
			),
		};
	}

	const diffEffects: ChannelDiffEffects = {
		stopCaptureIfUnused: (streamId) => helper.stopCaptureIfUnused(streamId),
		retireChannel(channel) {
			const removed = channelRemovedMessage(channel.id);
			for (const client of [...channel.clients]) {
				sessions.detach(client);
				sendStateChange(client, removed);
			}
			resetTimelineCounter(state.timelineFrameCounters, "channel", channel.id);
			encoders.release(getTimelineKey("channel", channel.id));
		},
		pruneMixers: () => audioRouter.pruneMixers(state.channels),
	};

	function replaceChannels(channels: unknown, res: express.Response) {
		const reading = readChannelList(channels, state.channels);
		if (reading.problem !== undefined) {
			res.status(400).json({ error: reading.problem });
			return;
		}
		const previous = state.channels;
		state.channels = reading.channels;
		applyChannelDiff(diffChannels(previous, reading.channels), diffEffects);

		// Broadcast updated channels to all listeners
		broadcastChannelList();
		res.json({
			ok: true,
			channels: listChannels(state.channels, state.streams),
		});
	}

	router.get("/streams", (_req, res) => {
		res.json({ streams: listStreams(state.streams) });
	});

	router.get("/channels", (_req, res) => {
		const snapshot: ChannelSnapshot = {
			listenerCount: sessions.listeningCount(),
			channels: Array.from(state.channels.values(), describeChannel),
		};
		res.json(snapshot);
	});

	router.post("/channels", (req, res) => {
		replaceChannels(req.body?.channels, res);
	});

	router.post("/channel-command", (req, res) => {
		let channels: unknown;
		try {
			channels = applyChannelCommand(state.channels, req.body);
		} catch (error) {
			res.status(400).json({
				error: errorMessage(error, "Invalid channel command"),
				code: "INVALID_CHANNEL_COMMAND",
			});
			return;
		}
		replaceChannels(channels, res);
	});

	return router;
}
