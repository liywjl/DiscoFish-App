import type WebSocket from "ws";

// A WebSocket is an EventEmitter, so an unhandled "error" event throws and
// takes the whole main process down. ws emits one for any protocol violation
// — a malformed frame, a bad opcode, an oversized payload — all of which an
// unauthenticated listener can send at will. Swallowing it here turns a
// remote crash into a dropped connection. Applies to the recorder socket too:
// it is local, but a crashing recorder should not take the app with it.
export function absorbSocketErrors(ws: WebSocket) {
	ws.on("error", (err: Error) => {
		console.warn("[server] websocket error:", err.message);
		try {
			ws.close();
		} catch {
			// already gone
		}
	});
}
