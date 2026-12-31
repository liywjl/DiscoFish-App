import type { Diagnostics } from "@discofish/protocol";
import WebSocket from "ws";
import {
	type RecorderAnswer,
	type RecorderEvent,
	type RecorderInstruction,
	type RecorderRequest,
	recorderEvent,
} from "../../shared/recorder-messages";
import { type JsonRecord, parseJsonRecord } from "../http/json-record";
import { absorbSocketErrors } from "../http/socket-errors";
import type { ServerState } from "../server-state";
import { createCaptureStops } from "./capture-stops";
import { HelperRequests } from "./helper-requests";
import type { StreamRegistry } from "./stream-registry";

export const HELPER_REPLACED_CLOSE_CODE = 4001;

export type HelperLink = {
	send(instruction: RecorderInstruction): void;
	request<Request extends RecorderRequest>(
		message: Request,
		timeoutMs?: number,
	): Promise<RecorderAnswer<Request["type"]>>;
	stopCaptureIfUnused(streamId: string): void;
	holdCaptures(covers: (streamId: string) => boolean): () => void;
};

type HelperConnectionDeps = {
	state: Pick<ServerState, "helperConnected">;
	streams: StreamRegistry;
	routeAudio(frame: Buffer): void;
	isCaptureInUse(streamId: string): boolean;
	broadcastError(code: string, message: string): void;
	diagnostics: Diagnostics;
	onNeedHelper?: () => void;
	onHelperDisconnected?: () => void;
	onHelperConnected?: () => void;
};

export function createHelperConnection({
	state,
	streams,
	routeAudio,
	isCaptureInUse,
	broadcastError,
	diagnostics,
	onNeedHelper,
	onHelperDisconnected,
	onHelperConnected,
}: HelperConnectionDeps) {
	const requests = new HelperRequests();
	let socket: WebSocket | null = null;

	function send(instruction: RecorderInstruction) {
		if (socket?.readyState === WebSocket.OPEN)
			socket.send(JSON.stringify(instruction));
	}

	const captureStops = createCaptureStops({
		isCaptureInUse,
		sendStop: (streamId) => send({ type: "stop_capture", streamId }),
	});

	const link: HelperLink = {
		send,
		request(message, timeoutMs) {
			onNeedHelper?.();
			return requests.request(message, timeoutMs);
		},
		stopCaptureIfUnused: captureStops.stopIfUnused,
		holdCaptures: captureStops.holdDuringStart,
	};

	function stopLateCapture({ streamId }: JsonRecord) {
		if (typeof streamId === "string") captureStops.stopIfUnused(streamId);
	}

	function receiveAnswer(answer: JsonRecord) {
		const wasExpected = requests.receive(answer);
		if (!wasExpected) stopLateCapture(answer);
	}

	function receiveEvent(event: RecorderEvent) {
		switch (event.type) {
			case "register_stream":
				streams.register(event);
				return;
			case "stop_stream":
				streams.stop(event.streamId);
				return;
			case "capture_error":
				broadcastError(event.code, event.error);
		}
	}

	function receiveControl(data: WebSocket.RawData) {
		const message = parseJsonRecord(data);
		if (message?.requestId) {
			receiveAnswer(message);
			return;
		}
		const event = recorderEvent.safeParse(message);
		if (event.success) receiveEvent(event.data);
		else console.warn("[helper] ignoring malformed control message");
	}

	function receiveAudio(data: WebSocket.RawData) {
		if (!Buffer.isBuffer(data)) return;
		try {
			routeAudio(data);
		} catch (error) {
			console.error("[audio] binary frame error:", error);
		}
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
		streams.endAll();
	}

	function disconnect() {
		socket = null;
		requests.disconnect();
		state.helperConnected = false;
		diagnostics.record("helper.disconnected");
		streams.endAll();
		onHelperDisconnected?.();
	}

	function accept(ws: WebSocket) {
		absorbSocketErrors(ws);
		retirePreviousHelper();
		socket = ws;
		state.helperConnected = true;
		diagnostics.record("helper.connected");
		requests.connect((request) => ws.send(JSON.stringify(request)));
		onHelperConnected?.();

		ws.on("message", (data, isBinary) => {
			if (socket !== ws) return;
			if (isBinary) receiveAudio(data);
			else receiveControl(data);
		});
		ws.on("close", () => {
			if (socket === ws) disconnect();
		});
	}

	return { link, accept, shutdown: () => requests.disconnect() };
}
