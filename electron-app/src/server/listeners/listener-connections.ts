import type { Diagnostics } from "@discofish/protocol";
import WebSocket, { type WebSocketServer } from "ws";
import type { DebugTones } from "../audio/debug-tone-session";
import { absorbSocketErrors } from "../http/socket-errors";
import { sendStateChange } from "./backpressure";
import type { ListenerSession, ListenerSessions } from "./listener-sessions";
import {
	createMessageRateLimiter,
	LISTENER_MESSAGE_LIMIT,
} from "./message-rate-limit";

// Ping listener clients periodically so we can estimate RTT.
const PING_INTERVAL_MS = 4000;
const PONG_TIMEOUT_MS = 15000; // Remove clients that haven't responded in 15 seconds
const POLICY_VIOLATION_CLOSE_CODE = 1008;

type ListenerConnectionDeps = {
	wss: WebSocketServer;
	sessions: ListenerSessions;
	debugTones: Pick<DebugTones, "stop">;
	handleMessage(
		ws: WebSocket,
		session: ListenerSession,
		data: WebSocket.RawData,
	): void;
	greeting(): string[];
	scheduleListenerCountBroadcast(): void;
	diagnostics: Diagnostics;
};

function recordPong(session: ListenerSession) {
	const now = Date.now();
	session.lastPongAt = now;
	if (session.lastPingSentAt) {
		session.lastRttMs = Math.max(0, now - session.lastPingSentAt);
	}
}

function silentForMs(session: ListenerSession, now: number) {
	return now - (session.lastPongAt ?? session.connectedAt);
}

export function startListenerConnections({
	wss,
	sessions,
	debugTones,
	handleMessage,
	greeting,
	scheduleListenerCountBroadcast,
	diagnostics,
}: ListenerConnectionDeps) {
	function closeListener(ws: WebSocket) {
		debugTones.stop(ws);
		if (sessions.close(ws)) scheduleListenerCountBroadcast();
		diagnostics.record("listener.disconnected", { clients: sessions.size });
	}

	wss.on("connection", (ws, req) => {
		absorbSocketErrors(ws);
		const session = sessions.open(ws, req?.socket?.remoteAddress);
		diagnostics.record("listener.connected", { clients: sessions.size });
		for (const payload of greeting()) sendStateChange(ws, payload);

		const messageLimiter = createMessageRateLimiter(
			LISTENER_MESSAGE_LIMIT,
			Date.now(),
		);
		ws.on("pong", () => {
			if (messageLimiter.check(Date.now()) === "disconnect") ws.terminate();
			else recordPong(session);
		});
		ws.on("ping", (data) => {
			const verdict = messageLimiter.check(Date.now());
			if (verdict === "disconnect") ws.terminate();
			if (verdict === "accept") ws.pong(data);
		});
		ws.on("message", (data) => {
			const verdict = messageLimiter.check(Date.now());
			if (verdict === "disconnect") {
				ws.close(POLICY_VIOLATION_CLOSE_CODE, "Too many messages");
				return;
			}
			if (verdict === "drop") return;
			handleMessage(ws, session, data);
		});
		ws.on("close", () => closeListener(ws));
	});

	function pingOrReap(client: WebSocket, now: number) {
		const session = sessions.get(client);
		if (client.readyState !== WebSocket.OPEN || !session) return;
		const silenceMs = silentForMs(session, now);
		if (silenceMs > PONG_TIMEOUT_MS) {
			console.log(
				`[server] Removing stale client ${session.id} (last heard ${silenceMs}ms ago)`,
			);
			client.terminate();
			return;
		}
		session.lastPingSentAt = now;
		try {
			client.ping();
		} catch {
			// ignore
		}
	}

	const pingTimer = setInterval(() => {
		const now = Date.now();
		for (const client of wss.clients) pingOrReap(client, now);
	}, PING_INTERVAL_MS);

	return {
		stop() {
			clearInterval(pingTimer);
		},
	};
}
