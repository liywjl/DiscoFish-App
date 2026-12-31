import type { Diagnostics } from "@discofish/protocol";
import WebSocket from "ws";
import type { WindowInfo } from "../../../shared/host-payloads";
import { HelperRequests } from "../helper-requests";
import { createCaptureStops } from "./capture-stops";
import { HelperReplyWaiters } from "./helper-replies";
import { isJsonRecord, type JsonRecord, parseJsonRecord } from "./json-record";
import { absorbSocketErrors } from "./socket-errors";
import type { ServerState } from "./state-types";
import type { StreamRegistry } from "./stream-registry";

export const HELPER_REPLACED_CLOSE_CODE = 4001;
const DEVICE_REQUEST_TIMEOUT_MS = 30_000;

export type HelperListReply = "windows_list" | "apps_list";

export type DeviceReply = {
	devices?: unknown[];
	streamId?: string;
	error?: string;
};

type ReplyWait = { timeoutMs: number; signal?: AbortSignal };

export type HelperLink = {
	isConnected(): boolean;
	wake(): void;
	send(message: unknown): void;
	request(message: JsonRecord, timeoutMs?: number): Promise<JsonRecord>;
	requestDevice(type: string, fields?: JsonRecord): Promise<DeviceReply>;
	nextReply(type: HelperListReply, wait: ReplyWait): Promise<boolean>;
	stopCaptureIfUnused(streamId: string): void;
	holdCaptures(covers: (streamId: string) => boolean): () => void;
};

type HelperConnectionDeps = {
	state: Pick<ServerState, "helperConnected" | "windowsCache" | "appsCache">;
	streams: StreamRegistry;
	routeAudio(frame: Buffer): void;
	isCaptureInUse(streamId: string): boolean;
	broadcastError(code: string, message: string): void;
	diagnostics: Diagnostics;
	deviceCapture: boolean;
	onNeedHelper?: () => void;
	onHelperDisconnected?: () => void;
	onHelperConnected?: (link: HelperLink) => void;
};

type ControlHandler = (message: JsonRecord, answeredRequest: boolean) => void;

function readWindowList(windows: unknown): WindowInfo[] {
	if (!Array.isArray(windows)) return [];
	return windows.filter(isJsonRecord).map((window) => ({
		windowID: Number(window.windowID),
		title: String(window.title || ""),
		ownerPID: Number(window.ownerPID),
		ownerAppName: String(window.ownerAppName || ""),
		bundleId: window.bundleId ? String(window.bundleId) : undefined,
		icon: window.icon ? String(window.icon) : undefined,
	}));
}

function readAppList(apps: unknown): ServerState["appsCache"] {
	if (!Array.isArray(apps)) return [];
	return apps.filter(isJsonRecord).map((app) => ({
		pid: Number(app.pid),
		name: String(app.name || ""),
		icon: app.icon ? String(app.icon) : undefined,
	}));
}

function readDeviceReply(message: JsonRecord): DeviceReply {
	return {
		devices: Array.isArray(message.devices) ? message.devices : undefined,
		streamId:
			typeof message.streamId === "string" ? message.streamId : undefined,
		error: typeof message.error === "string" ? message.error : undefined,
	};
}

export function createHelperConnection({
	state,
	streams,
	routeAudio,
	isCaptureInUse,
	broadcastError,
	diagnostics,
	deviceCapture,
	onNeedHelper,
	onHelperDisconnected,
	onHelperConnected,
}: HelperConnectionDeps) {
	const requests = new HelperRequests();
	const listReplies = new HelperReplyWaiters();
	const deviceRequests = new Map<string, (reply: DeviceReply) => void>();
	let deviceRequestSequence = 0;
	let socket: WebSocket | null = null;

	function send(message: unknown) {
		if (socket?.readyState === WebSocket.OPEN)
			socket.send(JSON.stringify(message));
	}

	const captureStops = createCaptureStops({
		isCaptureInUse,
		sendStop: (streamId) => send({ type: "stop_capture", streamId }),
	});

	function stopOrphanedCapture(streamId: unknown) {
		if (typeof streamId === "string" && streamId)
			captureStops.stopIfUnused(streamId);
	}

	function requestDevice(
		type: string,
		fields: JsonRecord = {},
	): Promise<DeviceReply> {
		return new Promise((resolve, reject) => {
			if (!state.helperConnected || !deviceCapture) {
				reject(
					new Error(
						"Audio device capture is unavailable. Start the macOS audio helper and try again.",
					),
				);
				return;
			}
			const requestId = `device_request_${++deviceRequestSequence}`;
			const timer = setTimeout(() => {
				deviceRequests.delete(requestId);
				reject(
					new Error(
						"Audio device request timed out. Check microphone permission and try again.",
					),
				);
			}, DEVICE_REQUEST_TIMEOUT_MS);
			deviceRequests.set(requestId, (reply) => {
				clearTimeout(timer);
				deviceRequests.delete(requestId);
				resolve(reply);
			});
			send({ type, requestId, ...fields });
		});
	}

	const link: HelperLink = {
		isConnected: () => state.helperConnected,
		wake: () => onNeedHelper?.(),
		send,
		request(message, timeoutMs) {
			onNeedHelper?.();
			return requests.request(message, timeoutMs);
		},
		requestDevice,
		nextReply: (type, wait) => listReplies.next(type, wait),
		stopCaptureIfUnused: captureStops.stopIfUnused,
		holdCaptures: captureStops.holdDuringStart,
	};

	function completeDeviceRequest(message: JsonRecord) {
		const complete = deviceRequests.get(String(message.requestId));
		if (complete) {
			complete(readDeviceReply(message));
			return;
		}
		stopOrphanedCapture(message.streamId);
	}

	const controlHandlers = new Map<string, ControlHandler>([
		[
			"capture_error",
			(message) => {
				if (!message.requestId)
					broadcastError(String(message.code), String(message.error));
			},
		],
		[
			"microphone_response",
			(message, answeredRequest) => {
				if (!answeredRequest) stopOrphanedCapture(message.streamId);
			},
		],
		["device_response", completeDeviceRequest],
		[
			"windows_list",
			(message) => {
				state.windowsCache = readWindowList(message.windows);
				listReplies.deliver("windows_list");
			},
		],
		[
			"apps_list",
			(message) => {
				state.appsCache = readAppList(message.apps);
				listReplies.deliver("apps_list");
			},
		],
		["register_stream", (message) => streams.register(message)],
		["stop_stream", (message) => streams.stop(String(message.streamId || ""))],
	]);

	function receiveControl(data: WebSocket.RawData) {
		const message = parseJsonRecord(data);
		if (!message) {
			console.warn("[helper] ignoring malformed control message");
			return;
		}
		try {
			const answeredRequest = requests.receive(message);
			controlHandlers.get(String(message.type))?.(message, answeredRequest);
		} catch (error) {
			console.error("[helper] control message failed:", error);
		}
	}

	function receiveAudio(data: WebSocket.RawData) {
		if (!Buffer.isBuffer(data)) return;
		try {
			routeAudio(data);
		} catch (error) {
			console.error("[audio] binary frame error:", error);
		}
	}

	function releaseHelperState() {
		for (const complete of deviceRequests.values())
			complete({ error: "Audio helper disconnected. Try again." });
		state.windowsCache = [];
		// Clear apps cache to free memory from potentially large icon base64 strings
		state.appsCache = [];
		listReplies.cancelAll();
		streams.endAll();
	}

	function retirePreviousHelper() {
		const previous = socket;
		if (!previous) return;
		socket = null;
		previous.close(
			HELPER_REPLACED_CLOSE_CODE,
			"Replaced by a newer helper connection",
		);
		diagnostics.record("helper.disconnected");
		releaseHelperState();
	}

	function disconnect() {
		socket = null;
		requests.disconnect();
		state.helperConnected = false;
		diagnostics.record("helper.disconnected");
		releaseHelperState();
		onHelperDisconnected?.();
	}

	function accept(ws: WebSocket) {
		absorbSocketErrors(ws);
		retirePreviousHelper();
		socket = ws;
		state.helperConnected = true;
		diagnostics.record("helper.connected");
		requests.connect((message) => ws.send(JSON.stringify(message)));
		onHelperConnected?.(link);

		ws.on("message", (data, isBinary) => {
			if (socket !== ws) return;
			if (isBinary) receiveAudio(data);
			else receiveControl(data);
		});
		ws.on("close", () => {
			if (socket === ws) disconnect();
		});
	}

	return {
		link,
		accept,
		shutdown() {
			requests.disconnect();
			listReplies.cancelAll();
		},
	};
}
