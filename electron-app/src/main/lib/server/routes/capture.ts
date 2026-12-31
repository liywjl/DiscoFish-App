import express from "express";
import { z } from "zod";
import {
	type ChannelInput,
	microphoneSourceId,
	type StartCaptureBody,
} from "../../../../shared/channel-input";
import {
	type CaptureSource,
	captureSourceSchema,
	type WindowInfo,
} from "../../../../shared/recorder-messages";
import type { CaptureGateway } from "../capture-gateway";
import {
	addChannelInput,
	MAX_INPUT_NAME_LENGTH,
	rememberInput,
	removeChannelInput,
} from "../channel-store";
import type { HelperLink } from "../helper-connection";
import { HelperRequestError } from "../helper-requests";
import type { JsonRecord } from "../json-record";
import { errorMessage } from "../request-errors";
import type { ChannelState, ServerState } from "../state-types";

const startCaptureBody: z.ZodType<StartCaptureBody> = z.object({
	channelId: z.string().min(1),
	source: captureSourceSchema,
	sourceId: z.string().optional(),
	displayName: z.string().optional(),
});

type CaptureRouteDeps = {
	gateway: CaptureGateway;
	helper: HelperLink;
	state: Pick<ServerState, "channels">;
	broadcastChannelList(): void;
};

function capturesOf(source: CaptureSource): (streamId: string) => boolean {
	if (source.kind === "window")
		return (streamId) => streamId === `window_${source.windowID}`;
	return (streamId) => streamId.startsWith(`${source.kind}_`);
}

function optionalChannelId(body: JsonRecord | undefined): string | undefined {
	return body?.channelId ? String(body.channelId) : undefined;
}

function helperFailure(res: express.Response, error: unknown) {
	const code =
		error instanceof HelperRequestError ? error.code : "capture_failed";
	res.status(code.endsWith("permission_missing") ? 403 : 503).json({
		code,
		error: errorMessage(error, "Audio capture failed. Try again."),
	});
}

async function sendList(res: express.Response, list: () => Promise<object>) {
	try {
		res.json(await list());
	} catch (error) {
		helperFailure(res, error);
	}
}

async function sendPermissionReport(
	res: express.Response,
	report: () => Promise<object>,
) {
	try {
		res.json(await report());
	} catch (error) {
		res.status(503).json({
			supported: true,
			recording: "unavailable",
			error: errorMessage(error, "Audio helper unavailable."),
		});
	}
}

function refuseRemovedChannel(res: express.Response) {
	res
		.status(409)
		.json({ error: "Channel was removed.", code: "CHANNEL_UNAVAILABLE" });
}

export function captureRoutes({
	gateway,
	helper,
	state,
	broadcastChannelList,
}: CaptureRouteDeps): express.Router {
	const router = express.Router();
	let listedWindows: WindowInfo[] = [];

	function connectInput(channel: ChannelState, input: ChannelInput) {
		addChannelInput(state.channels, channel, input.streamId);
		rememberInput(channel, input);
		broadcastChannelList();
	}

	function describeInput(
		{ source, sourceId, displayName }: StartCaptureBody,
		streamId: string,
	): ChannelInput {
		if (source.kind === "window") {
			return {
				streamId,
				name: `${source.ownerAppName} - ${source.title}`,
				pid: source.ownerPID,
				icon: listedWindows.find(({ windowID }) => windowID === source.windowID)
					?.icon,
				source,
			};
		}
		return {
			streamId,
			name: (displayName ?? source.deviceUID).slice(0, MAX_INPUT_NAME_LENGTH),
			pid: 0,
			sourceId:
				source.kind === "microphone"
					? microphoneSourceId(source.deviceUID, source.channel)
					: sourceId,
			source,
		};
	}

	function removeCaptureFromChannels(
		streamId: string,
		channelId: string | undefined,
	) {
		// If channelId provided, remove this stream from the channel
		const targets = channelId
			? [state.channels.get(channelId)]
			: [...state.channels.values()];
		for (const channel of targets) {
			if (!channel?.streamIds.includes(streamId)) continue;
			removeChannelInput(state.channels, channel, streamId);
		}
		broadcastChannelList();
	}

	router.get("/permissions", (_req, res) =>
		sendPermissionReport(res, () => gateway.permissions()),
	);

	router.post("/permissions/request", (_req, res) =>
		sendPermissionReport(res, () => gateway.requestPermission()),
	);

	router.get("/windows", (_req, res) =>
		sendList(res, async () => {
			const list = await gateway.listWindows();
			listedWindows = list.windows;
			return list;
		}),
	);

	router.get("/microphones", (_req, res) =>
		sendList(res, () => gateway.listMicrophones()),
	);

	router.get("/audio-devices", (_req, res) =>
		sendList(res, () => gateway.listAudioDevices()),
	);

	router.post("/start-capture", async (req, res) => {
		const body = startCaptureBody.safeParse(req.body);
		if (!body.success) {
			res.status(400).json({ error: "Select an available input and channel." });
			return;
		}
		const { channelId, source } = body.data;
		if (!state.channels.has(channelId)) {
			refuseRemovedChannel(res);
			return;
		}
		const releaseHold = helper.holdCaptures(capturesOf(source));
		try {
			const streamId = await gateway.startCapture(source);
			const channel = state.channels.get(channelId);
			if (!channel) {
				helper.stopCaptureIfUnused(streamId);
				refuseRemovedChannel(res);
				return;
			}
			connectInput(channel, describeInput(body.data, streamId));
			res.json({ streamId });
		} catch (error) {
			helperFailure(res, error);
		} finally {
			releaseHold();
		}
	});

	router.post("/stop", (req, res) => {
		const streamId = String(req.body?.streamId || "");
		if (!streamId) {
			res.status(400).json({ error: "Missing streamId" });
			return;
		}
		removeCaptureFromChannels(streamId, optionalChannelId(req.body));
		helper.stopCaptureIfUnused(streamId);
		res.json({ ok: true });
	});

	return router;
}
