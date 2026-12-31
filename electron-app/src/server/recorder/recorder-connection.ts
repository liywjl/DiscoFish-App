import type { Diagnostics } from "@discofish/protocol";
import WebSocket from "ws";
import {
	type RecorderAnswer,
	type RecorderEvent,
	type RecorderInstruction,
	type RecorderRequest,
	recorderEvent,
} from "../../shared/recorder-messages";
import { parseJsonRecord } from "../http/json-record";
import { absorbSocketErrors } from "../http/socket-errors";
import type { ServerState } from "../server-state";
import { RecorderRequests } from "./recorder-requests";
import type { StreamRegistry } from "./stream-registry";

export const RECORDER_REPLACED_CLOSE_CODE = 4001;

type RecorderConnectionDeps = {
	state: Pick<ServerState, "recorderConnected">;
	streams: StreamRegistry;
	routeAudio(frame: Buffer): void;
	broadcastError(code: string, message: string): void;
	diagnostics: Diagnostics;
	onNeeded?: () => void;
	onConnected(): void;
	onDisconnected?: () => void;
	onLateCapture(streamId: string): void;
};

export function createRecorderConnection({
	state,
	streams,
	routeAudio,
	broadcastError,
	diagnostics,
	onNeeded,
	onConnected,
	onDisconnected,
	onLateCapture,
}: RecorderConnectionDeps) {
	const requests = new RecorderRequests();
	let socket: WebSocket | null = null;

	function send(instruction: RecorderInstruction) {
		if (socket?.readyState === WebSocket.OPEN)
			socket.send(JSON.stringify(instruction));
	}

	function request<Request extends RecorderRequest>(
		message: Request,
		timeoutMs?: number,
	): Promise<RecorderAnswer<Request["type"]>> {
		onNeeded?.();
		return requests.request(message, timeoutMs);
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
			const wasExpected = requests.receive(message);
			if (!wasExpected && typeof message.streamId === "string")
				onLateCapture(message.streamId);
			return;
		}
		const event = recorderEvent.safeParse(message);
		if (event.success) receiveEvent(event.data);
		else console.warn("[recorder] ignoring malformed control message");
	}

	function receiveAudio(data: WebSocket.RawData) {
		if (!Buffer.isBuffer(data)) return;
		try {
			routeAudio(data);
		} catch (error) {
			console.error("[audio] binary frame error:", error);
		}
	}

	function retirePreviousRecorder() {
		const previous = socket;
		if (!previous) return;
		socket = null;
		previous.close(
			RECORDER_REPLACED_CLOSE_CODE,
			"Replaced by a newer recorder connection",
		);
		diagnostics.record("helper.disconnected");
		streams.endAll();
	}

	function disconnect() {
		socket = null;
		requests.disconnect();
		state.recorderConnected = false;
		diagnostics.record("helper.disconnected");
		streams.endAll();
		onDisconnected?.();
	}

	function accept(ws: WebSocket) {
		absorbSocketErrors(ws);
		retirePreviousRecorder();
		socket = ws;
		state.recorderConnected = true;
		diagnostics.record("helper.connected");
		requests.connect((request) => ws.send(JSON.stringify(request)));
		onConnected();

		ws.on("message", (data, isBinary) => {
			if (socket !== ws) return;
			if (isBinary) receiveAudio(data);
			else receiveControl(data);
		});
		ws.on("close", () => {
			if (socket === ws) disconnect();
		});
	}

	return { accept, send, request, shutdown: () => requests.disconnect() };
}
