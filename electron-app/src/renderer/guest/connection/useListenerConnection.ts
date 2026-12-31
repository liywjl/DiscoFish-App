import { useEffect, useState, useSyncExternalStore } from "react";
import { makeWsUrl } from "../../server-api/server-messages";
import { createListenerConnection } from "./listener-connection";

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
