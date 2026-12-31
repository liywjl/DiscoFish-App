import {
	type StreamCommand,
	type StreamEnvelope,
	type StreamEvent,
	transferablesOf,
} from "./listener-stream-protocol";
import {
	type ListenerStreamSession,
	type ListenerStreamSessionOptions,
	openListenerStreamSession,
} from "./listener-stream-session";

type ConnectCommand = Extract<StreamCommand, { type: "connect" }>;

export interface ListenerStreamWorkerHostOptions
	extends Pick<ListenerStreamSessionOptions, "createSocket" | "createDecoder"> {
	post: (envelope: StreamEnvelope, transfer: Transferable[]) => void;
	createClock: (pageTimeOrigin: number) => () => number;
}

interface ActiveSession {
	connectionId: number;
	session: ListenerStreamSession;
}

export function createListenerStreamWorkerHost(
	options: ListenerStreamWorkerHostOptions,
) {
	let active: ActiveSession | null = null;

	function postEvent(connectionId: number, event: StreamEvent) {
		options.post({ connectionId, event }, transferablesOf(event));
	}

	function sessionFor(connectionId: number): ListenerStreamSession | null {
		return active?.connectionId === connectionId ? active.session : null;
	}

	function closeActiveSession() {
		active?.session.close();
		active = null;
	}

	function connect({ connectionId, url, pageTimeOrigin }: ConnectCommand) {
		closeActiveSession();
		try {
			const session = openListenerStreamSession({
				url,
				emit: (event) => postEvent(connectionId, event),
				now: options.createClock(pageTimeOrigin),
				createSocket: options.createSocket,
				createDecoder: options.createDecoder,
			});
			active = { connectionId, session };
		} catch (error) {
			console.warn("[listener-stream] Worker could not connect:", error);
			postEvent(connectionId, { type: "transport_failed" });
		}
	}

	function close(connectionId: number) {
		if (sessionFor(connectionId)) closeActiveSession();
	}

	function handle(command: StreamCommand) {
		switch (command.type) {
			case "connect":
				connect(command);
				return;
			case "send":
				sessionFor(command.connectionId)?.send(command.message);
				return;
			case "stop_decoding":
				sessionFor(command.connectionId)?.stopDecoding();
				return;
			case "close":
				close(command.connectionId);
				return;
		}
	}

	return { handle };
}
