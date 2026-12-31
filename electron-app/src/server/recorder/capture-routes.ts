import express from "express";
import { z } from "zod";
import {
	appStreamId,
	type ChannelInput,
	microphoneSourceId,
	type StartCaptureBody,
} from "../../shared/channel-input";
import {
	type CapturableApp,
	type CaptureSource,
	captureSourceSchema,
} from "../../shared/recorder-messages";
import { removeInput, saveInput } from "../channels/channel-inputs";
import type { JsonRecord } from "../http/json-record";
import { errorMessage } from "../http/request-errors";
import type { ChannelState, ServerState } from "../server-state";
import type { Recorder } from "./recorder";
import { RecorderRequestError } from "./recorder-requests";

const MAX_INPUT_NAME_LENGTH = 200;

const startCaptureBody: z.ZodType<StartCaptureBody> = z.object({
	channelId: z.string().min(1),
	source: captureSourceSchema,
	sourceId: z.string().optional(),
	displayName: z.string().optional(),
});

type CaptureRouteDeps = {
	recorder: Recorder;
	state: Pick<ServerState, "channels">;
	broadcastChannelList(): void;
};

function capturesOf(source: CaptureSource): (streamId: string) => boolean {
	if (source.kind === "app")
		return (streamId) => streamId === appStreamId(source);
	return (streamId) => streamId.startsWith(`${source.kind}_`);
}

function optionalChannelId(body: JsonRecord | undefined): string | undefined {
	return body?.channelId ? String(body.channelId) : undefined;
}

function recorderFailure(res: express.Response, error: unknown) {
	const code =
		error instanceof RecorderRequestError ? error.code : "capture_failed";
	res.status(code.endsWith("permission_missing") ? 403 : 503).json({
		code,
		error: errorMessage(error, "Audio capture failed. Try again."),
	});
}

async function sendList(res: express.Response, list: () => Promise<object>) {
	try {
		res.json(await list());
	} catch (error) {
		recorderFailure(res, error);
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
	recorder,
	state,
	broadcastChannelList,
}: CaptureRouteDeps): express.Router {
	const router = express.Router();
	let listedApps: CapturableApp[] = [];

	function connectInput(channel: ChannelState, input: ChannelInput) {
		saveInput(channel, input);
		broadcastChannelList();
	}

	function describeInput(
		{ source, sourceId, displayName }: StartCaptureBody,
		streamId: string,
	): ChannelInput {
		if (source.kind === "app") {
			return {
				streamId,
				name: `${source.appName} - ${source.title}`,
				pid: source.appPid,
				icon: listedApps.find(({ id }) => id === source.id)?.icon,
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
			if (channel) removeInput(channel, streamId);
		}
		broadcastChannelList();
	}

	router.get("/permissions", (_req, res) =>
		sendPermissionReport(res, () => recorder.permissions()),
	);

	router.post("/permissions/request", (_req, res) =>
		sendPermissionReport(res, () => recorder.requestPermission()),
	);

	router.get("/apps", (_req, res) =>
		sendList(res, async () => {
			const list = await recorder.listApps();
			listedApps = list.apps;
			return list;
		}),
	);

	router.get("/microphones", (_req, res) =>
		sendList(res, () => recorder.listMicrophones()),
	);

	router.get("/audio-devices", (_req, res) =>
		sendList(res, () => recorder.listAudioDevices()),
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
		const releaseHold = recorder.holdCaptures(capturesOf(source));
		try {
			const streamId = await recorder.startCapture(source);
			const channel = state.channels.get(channelId);
			if (!channel) {
				recorder.stopCaptureIfUnused(streamId);
				refuseRemovedChannel(res);
				return;
			}
			connectInput(channel, describeInput(body.data, streamId));
			res.json({ streamId });
		} catch (error) {
			recorderFailure(res, error);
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
		recorder.stopCaptureIfUnused(streamId);
		res.json({ ok: true });
	});

	return router;
}
