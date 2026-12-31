import { useCallback, useEffect, useState } from "react";
import { makeWsUrl } from "../../server-api/server-messages";
import type { ServerError } from "./ErrorBanner";

/**
 * Connects to the client WS endpoint and listens for server_error messages.
 * Maintains a deduplicated list of active errors (keyed by error code).
 */
const RECONNECT_DELAY_MS = 3000;

export function useServerErrors() {
	const [errors, setErrors] = useState<ServerError[]>([]);

	useEffect(() => {
		const url = makeWsUrl("/api/stream-ws");
		let reconnectTimer: ReturnType<typeof setTimeout>;
		let unmounted = false;
		let socket: WebSocket | null = null;

		function connect() {
			if (unmounted) return;
			const ws = new WebSocket(url);
			socket = ws;
			ws.onopen = () => {
				if (unmounted) ws.close();
			};

			ws.onmessage = (evt) => {
				if (unmounted || typeof evt.data !== "string") return;
				try {
					const msg = JSON.parse(evt.data);
					if (msg.type === "server_error") {
						setErrors((prev) => {
							// Deduplicate by code — replace existing or append
							const filtered = prev.filter((e) => e.code !== msg.code);
							return [...filtered, { code: msg.code, message: msg.message }];
						});
					}
				} catch {
					// ignore non-JSON
				}
			};

			ws.onclose = () => {
				socket = null;
				if (!unmounted) {
					reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
				}
			};
		}

		// Let StrictMode's setup/cleanup check finish before opening a connection.
		queueMicrotask(connect);

		return () => {
			unmounted = true;
			clearTimeout(reconnectTimer);
			// A pending handshake closes in onopen to avoid aborting the connection.
			if (socket?.readyState === WebSocket.OPEN) socket.close();
		};
	}, []);

	const dismiss = useCallback((code: string) => {
		setErrors((prev) => prev.filter((e) => e.code !== code));
	}, []);

	return { errors, dismiss };
}
