import { useEffect, useState, useSyncExternalStore } from "react";
import { createListenerConnection } from "../lib/listener-connection";
import { makeWsUrl } from "../lib/ws";

export function useListenerConnection() {
	const [connection] = useState(() =>
		createListenerConnection(makeWsUrl("/api/stream-ws")),
	);
	const snapshot = useSyncExternalStore(
		connection.subscribe,
		connection.snapshot,
	);

	useEffect(() => {
		connection.open();
		return connection.close;
	}, [connection]);

	return {
		...snapshot,
		joinChannel: connection.joinChannel,
		playDebugTone: connection.playDebugTone,
		leave: connection.leave,
		setOnAudioData: connection.setOnAudioData,
	};
}
