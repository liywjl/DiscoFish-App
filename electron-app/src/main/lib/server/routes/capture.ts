import express from "express";
import type { ChannelInput } from "../../../../shared/channel-input";
import { HelperRequestError } from "../../helper-requests";
import type {
	CaptureGateway,
	PermissionReport,
	SourceListRoute,
} from "../capture-gateway";
import {
	addChannelInput,
	MAX_INPUT_NAME_LENGTH,
	rememberInput,
	removeChannelInput,
} from "../channel-store";
import type { HelperLink } from "../helper-connection";
import type { JsonRecord } from "../json-record";
import { errorMessage } from "../request-errors";
import type { ChannelState, ServerState } from "../state-types";

const MAX_MICROPHONE_INPUT = 256;
const MAX_DEVICE_CHANNEL = 255;

type CaptureRouteDeps = {
	gateway: CaptureGateway;
	helper: HelperLink;
	state: Pick<ServerState, "channels" | "windowsCache" | "appsCache">;
	broadcastStreamList(): void;
};

type CaptureStart = {
	command: JsonRecord;
	streamId: string;
	channelId?: string;
	input?: ChannelInput;
};

function isNonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value.length > 0;
}

function isIntegerBetween(value: unknown, minimum: number, maximum: number) {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		value >= minimum &&
		value <= maximum
	);
}

function isStereoPairStart(firstChannel: unknown): boolean {
	return (
		isIntegerBetween(firstChannel, 1, MAX_DEVICE_CHANNEL) &&
		Number(firstChannel) % 2 === 1
	);
}

function isMicrophoneStreamId(streamId: unknown): streamId is string {
	return typeof streamId === "string" && streamId.startsWith("microphone_");
}

function isDeviceStreamId(streamId: string): boolean {
	return streamId.startsWith("device_");
}

function optionalChannelId(body: JsonRecord | undefined): string | undefined {
	return body?.channelId ? String(body.channelId) : undefined;
}

function inputName(displayName: unknown, fallback: string): string {
	return String(displayName ?? fallback).slice(0, MAX_INPUT_NAME_LENGTH);
}

function helperFailure(res: express.Response, error: unknown) {
	const code =
		error instanceof HelperRequestError ? error.code : "capture_failed";
	res.status(code.endsWith("permission_missing") ? 403 : 503).json({
		code,
		error: errorMessage(error, "Audio capture failed. Try again."),
	});
}

async function sendPermissionReport(
	res: express.Response,
	report: () => Promise<PermissionReport>,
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
	broadcastStreamList,
}: CaptureRouteDeps): express.Router {
	const router = express.Router();

	function isKnownChannelId(channelId: unknown): channelId is string {
		return typeof channelId === "string" && state.channels.has(channelId);
	}

	function connectInput(channel: ChannelState, input: ChannelInput) {
		addChannelInput(state.channels, channel, input.streamId);
		rememberInput(channel, input);
	}

	function attachCapture(
		channel: ChannelState,
		streamId: string,
		input: ChannelInput | undefined,
	) {
		if (!addChannelInput(state.channels, channel, streamId)) return;
		if (input) rememberInput(channel, input);
		broadcastStreamList();
	}

	async function startCaptureForChannel(
		res: express.Response,
		{ command, streamId, channelId, input }: CaptureStart,
	) {
		if (channelId && !state.channels.has(channelId)) {
			refuseRemovedChannel(res);
			return;
		}
		const releaseHold = helper.holdCaptures((id) => id === streamId);
		try {
			await gateway.startCapture(command);
			joinChannel(res, { streamId, channelId, input });
		} catch (error) {
			helper.stopCaptureIfUnused(streamId);
			helperFailure(res, error);
		} finally {
			releaseHold();
		}
	}

	function joinChannel(
		res: express.Response,
		{ streamId, channelId, input }: Omit<CaptureStart, "command">,
	) {
		// If channelId provided, associate this stream with the channel
		const channel = channelId ? state.channels.get(channelId) : undefined;
		if (channelId && !channel) {
			helper.stopCaptureIfUnused(streamId);
			refuseRemovedChannel(res);
			return;
		}
		if (channel) attachCapture(channel, streamId, input);
		res.json({ ok: true, streamId });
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
		broadcastStreamList();
	}

	function sourceListHandler(route: SourceListRoute): express.RequestHandler {
		return async (_req, res) => {
			const requestClosed = new AbortController();
			res.once("close", () => requestClosed.abort());
			try {
				const body = await gateway.listSources(route, requestClosed.signal);
				if (body) res.json(body);
			} catch (error) {
				helperFailure(res, error);
			}
		};
	}

	router.get("/permissions", (_req, res) =>
		sendPermissionReport(res, () => gateway.permissions()),
	);

	router.post("/permissions/request", (_req, res) =>
		sendPermissionReport(res, () => gateway.requestPermission()),
	);

	router.get(
		"/windows",
		sourceListHandler({
			request: "list_windows",
			reply: "windows_list",
			field: "windows",
			cached: () => state.windowsCache,
		}),
	);

	router.get(
		"/apps",
		sourceListHandler({
			request: "list_apps",
			reply: "apps_list",
			field: "apps",
			cached: () => state.appsCache,
		}),
	);

	router.get("/microphones", async (_req, res) => {
		try {
			res.json(await gateway.listMicrophones());
		} catch (error) {
			helperFailure(res, error);
		}
	});

	router.post("/start-microphone", async (req, res) => {
		const { deviceUID, channel = 1, channelId } = req.body ?? {};
		const microphones = gateway.microphoneCapture;
		if (!microphones) {
			res
				.status(400)
				.json({ error: "Microphone capture is available on macOS." });
			return;
		}
		const isValidSelection =
			isNonEmptyString(deviceUID) &&
			isIntegerBetween(channel, 1, MAX_MICROPHONE_INPUT) &&
			isKnownChannelId(channelId);
		if (!isValidSelection) {
			res
				.status(400)
				.json({ error: "Select an available microphone, input, and channel." });
			return;
		}
		const releaseHold = helper.holdCaptures(isMicrophoneStreamId);
		try {
			const { streamId } = await microphones.start(deviceUID, channel);
			if (!isMicrophoneStreamId(streamId)) {
				throw new Error("Microphone capture did not start. Try again.");
			}
			const target = state.channels.get(channelId);
			if (!target) {
				helper.stopCaptureIfUnused(streamId);
				res.status(409).json({ error: "Channel was removed." });
				return;
			}
			connectInput(target, {
				streamId,
				name: inputName(req.body.displayName, deviceUID),
				pid: 0,
				sourceId: `microphone:${deviceUID}:${channel}`,
				microphone: { deviceUID, channel },
			});
			res.json({ streamId });
		} catch (error) {
			helperFailure(res, error);
		} finally {
			releaseHold();
		}
	});

	router.get("/audio-devices", async (_req, res) => {
		helper.wake();
		try {
			const result = await helper.requestDevice("list_audio_devices");
			if (result.error) throw new Error(result.error);
			res.json({ devices: result.devices ?? [] });
		} catch (error) {
			res
				.status(503)
				.json({ error: errorMessage(error, "Audio device request failed.") });
		}
	});

	router.post("/start-device", async (req, res) => {
		const { deviceUID, firstChannel, channelId } = req.body ?? {};
		const isValidSelection =
			isNonEmptyString(deviceUID) &&
			isStereoPairStart(firstChannel) &&
			isKnownChannelId(channelId);
		if (!isValidSelection) {
			res.status(400).json({
				error: "Select an available device, stereo pair, and channel",
			});
			return;
		}
		const releaseHold = helper.holdCaptures(isDeviceStreamId);
		try {
			const result = await helper.requestDevice("start_device_capture", {
				deviceUID,
				firstChannel,
			});
			if (result.error || !result.streamId) {
				res
					.status(422)
					.json({ error: result.error ?? "Capture did not start" });
				return;
			}
			const channel = state.channels.get(channelId);
			if (!channel) {
				helper.stopCaptureIfUnused(result.streamId);
				res.status(409).json({ error: "Channel was removed" });
				return;
			}
			connectInput(channel, {
				streamId: result.streamId,
				name: inputName(req.body.displayName, deviceUID),
				pid: 0,
				sourceId:
					typeof req.body.sourceId === "string" ? req.body.sourceId : undefined,
				deviceCapture: { deviceUID, firstChannel },
			});
			res.json({ streamId: result.streamId });
		} catch (error) {
			res
				.status(503)
				.json({ error: errorMessage(error, "Audio device request failed.") });
		} finally {
			releaseHold();
		}
	});

	router.post("/start", async (req, res) => {
		helper.wake();
		const pid = Number(req.body?.pid);
		const name = String(req.body?.name || "Unknown");
		if (!Number.isFinite(pid)) {
			res.status(400).json({ error: "Missing pid" });
			return;
		}
		await startCaptureForChannel(res, {
			command: { type: "start_capture", appPid: pid, appName: name },
			streamId: `stream_${pid}`,
			channelId: optionalChannelId(req.body),
		});
	});

	router.post("/start-window", async (req, res) => {
		helper.wake();
		const windowID = Number(req.body?.windowID);
		const windowTitle = String(req.body?.windowTitle || "Unknown Window");
		const ownerPID = Number(req.body?.ownerPID);
		const ownerAppName = String(req.body?.ownerAppName || "Unknown App");
		if (!Number.isFinite(windowID)) {
			res.status(400).json({ error: "Missing windowID" });
			return;
		}
		const streamId = `window_${windowID}`;
		await startCaptureForChannel(res, {
			command: {
				type: "start_window_capture",
				windowID,
				windowTitle,
				ownerPID,
				ownerAppName,
			},
			streamId,
			channelId: optionalChannelId(req.body),
			input: {
				streamId,
				name: `${ownerAppName} - ${windowTitle}`,
				pid: ownerPID,
				icon: state.windowsCache.find((win) => win.windowID === windowID)?.icon,
			},
		});
	});

	router.post(["/stop", "/stop-window"], (req, res) => {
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
