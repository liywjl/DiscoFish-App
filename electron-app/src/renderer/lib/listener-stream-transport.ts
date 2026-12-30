import type {
	StreamCommand,
	StreamEnvelope,
	StreamEvent,
} from "./listener-stream-protocol";
import {
	type ListenerStreamSessionOptions,
	openListenerStreamSession,
} from "./listener-stream-session";

type StreamEventHandler = (event: StreamEvent) => void;

export interface StreamConnection {
	readonly isOpen: boolean;
	send(message: string): void;
	stopDecoding(): void;
	close(): void;
}

export interface StreamTransport {
	connect(url: string, onEvent: StreamEventHandler): StreamConnection;
	dispose(): void;
}

export interface StreamWorker {
	onmessage: ((event: MessageEvent<StreamEnvelope>) => void) | null;
	onerror: ((event: ErrorEvent) => void) | null;
	postMessage(command: StreamCommand): void;
	terminate(): void;
}

interface WorkerConnectionState {
	connectionId: number;
	onEvent: StreamEventHandler;
	isOpen: boolean;
}

type MainThreadTransportOptions = Pick<
	ListenerStreamSessionOptions,
	"createSocket" | "createDecoder"
>;

export function createMainThreadTransport(
	options: MainThreadTransportOptions = {},
): StreamTransport {
	return {
		connect: (url, onEvent) =>
			openListenerStreamSession({
				...options,
				url,
				emit: onEvent,
				now: () => performance.now(),
			}),
		dispose: () => undefined,
	};
}

function isOpenAfter(event: StreamEvent, wasOpen: boolean): boolean {
	if (event.type === "open") return true;
	if (event.type === "closed") return false;
	return wasOpen;
}

export function createWorkerTransport(
	worker: StreamWorker,
	pageTimeOrigin: number,
): StreamTransport {
	let nextConnectionId = 0;
	let active: WorkerConnectionState | null = null;
	let hasFailed = false;

	function reportFailure(connection: WorkerConnectionState) {
		connection.onEvent({ type: "transport_failed" });
	}

	worker.onmessage = ({ data }) => {
		const connection = active;
		if (connection?.connectionId !== data.connectionId) return;
		connection.isOpen = isOpenAfter(data.event, connection.isOpen);
		connection.onEvent(data.event);
	};
	worker.onerror = () => {
		hasFailed = true;
		if (active) reportFailure(active);
	};

	return {
		connect(url, onEvent) {
			const connectionId = ++nextConnectionId;
			const connection = { connectionId, onEvent, isOpen: false };
			active = connection;
			worker.postMessage({
				type: "connect",
				connectionId,
				url,
				pageTimeOrigin,
			});
			if (hasFailed) queueMicrotask(() => reportFailure(connection));
			return {
				get isOpen() {
					return connection.isOpen;
				},
				send: (message) =>
					worker.postMessage({ type: "send", connectionId, message }),
				stopDecoding: () =>
					worker.postMessage({ type: "stop_decoding", connectionId }),
				close() {
					if (active === connection) active = null;
					worker.postMessage({ type: "close", connectionId });
				},
			};
		},
		dispose() {
			active = null;
			worker.onmessage = null;
			worker.onerror = null;
			worker.terminate();
		},
	};
}

function needsFallback(event: StreamEvent): boolean {
	return event.type === "transport_failed" || event.type === "codec_failed";
}

export function createFallbackTransport(
	primary: StreamTransport,
	createFallback: () => StreamTransport,
	onFallback: () => void = () => undefined,
): StreamTransport {
	let transport = primary;
	let usesFallback = false;

	function switchToFallback() {
		transport.dispose();
		transport = createFallback();
		usesFallback = true;
		onFallback();
	}

	return {
		connect(url, onEvent) {
			let connection: StreamConnection;
			const handleEvent = (event: StreamEvent) => {
				if (usesFallback || !needsFallback(event)) {
					onEvent(event);
					return;
				}
				connection.close();
				switchToFallback();
				connection = transport.connect(url, onEvent);
			};
			connection = transport.connect(url, handleEvent);
			return {
				get isOpen() {
					return connection.isOpen;
				},
				send: (message) => connection.send(message),
				stopDecoding: () => connection.stopDecoding(),
				close: () => connection.close(),
			};
		},
		dispose: () => transport.dispose(),
	};
}
