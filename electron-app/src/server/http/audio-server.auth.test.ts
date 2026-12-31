import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

// Live end-to-end check of the auth gates: boots the real server and drives it
// over HTTP + WebSocket. Verifies that the host control API and the capture-
// helper endpoint require the launch token, while the listener stream stays
// open to anyone (that is the whole point of listeners).

const TOKEN = "a".repeat(64);
const WRONG = "b".repeat(64);
const PORT = 34599;
const base = `http://127.0.0.1:${PORT}`;

let server: ServerApi;

beforeAll(async () => {
	server = createAudioServer({
		port: PORT,
		controlToken: TOKEN,
		devOrigins: ["http://localhost:5173"],
	});
	await new Promise((r) => setTimeout(r, 250));
});

afterAll(async () => {
	await server.close();
});

/** Resolves "open" if the socket connects, "rejected" if it's refused. */
function tryWs(
	url: string,
	options?: WebSocket.ClientOptions,
): Promise<"open" | "rejected" | "timeout"> {
	return new Promise((resolve) => {
		const ws = new WebSocket(url, options);
		const done = (v: "open" | "rejected" | "timeout") => {
			try {
				ws.close();
			} catch {
				// ignore
			}
			resolve(v);
		};
		ws.on("open", () => done("open"));
		ws.on("error", () => done("rejected"));
		setTimeout(() => done("timeout"), 1500);
	});
}

describe("host control API gate", () => {
	it.each([
		"/api/host/iroh",
		"/api/host/iroh/reset-ticket",
	])("protects Iroh state and mutation at %s", async (endpoint) => {
		for (const method of ["GET", "POST"]) {
			const response = await fetch(`${base}${endpoint}`, { method });
			expect(response.status).toBe(403);
		}
	});
	it("rejects a request with no token", async () => {
		const res = await fetch(`${base}/api/host/streams`);
		expect(res.status).toBe(403);
	});

	it("rejects a request with the wrong token", async () => {
		const res = await fetch(`${base}/api/host/streams`, {
			headers: { "x-control-token": WRONG },
		});
		expect(res.status).toBe(403);
	});

	it("accepts a request with the correct token", async () => {
		const res = await fetch(`${base}/api/host/streams`, {
			headers: { "x-control-token": TOKEN },
		});
		expect(res.status).toBe(200);
	});
});

// Electron's session CSP only reaches the desktop host window. Everything a
// phone or laptop loads comes off the wire from Express, so the headers have to
// be on the responses themselves.
describe("security headers", () => {
	it("sends CSP and hardening headers on real responses", async () => {
		const res = await fetch(`${base}/api/host/streams`, {
			headers: { "x-control-token": TOKEN },
		});
		expect(res.status).toBe(200);
		const csp = res.headers.get("content-security-policy");
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
		expect(csp).not.toContain("'unsafe-eval'");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("referrer-policy")).toBe("no-referrer");
		expect(res.headers.get("x-frame-options")).toBe("DENY");
		expect(res.headers.get("permissions-policy")).toContain("microphone=()");
	});

	it("sends them to unauthenticated callers too", async () => {
		const res = await fetch(`${base}/api/host/streams`);
		expect(res.status).toBe(403);
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
	});
});

describe("capture-helper endpoint gate (/api/audio-input)", () => {
	it("rejects a connection with no token", async () => {
		expect(await tryWs(`ws://127.0.0.1:${PORT}/api/audio-input`)).toBe(
			"rejected",
		);
	});

	it("rejects a connection with the wrong token", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/audio-input?token=${WRONG}`),
		).toBe("rejected");
	});

	it("accepts a loopback connection with the correct token", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/audio-input?token=${TOKEN}`),
		).toBe("open");
	});
});

describe("host events endpoint gate (/api/host/events-ws)", () => {
	const hostEvents = `ws://127.0.0.1:${PORT}/api/host/events-ws`;

	it("rejects a connection with no token", async () => {
		expect(await tryWs(hostEvents)).toBe("rejected");
	});

	it("rejects a connection with the wrong token", async () => {
		expect(await tryWs(`${hostEvents}?token=${WRONG}`)).toBe("rejected");
	});

	it("accepts a connection with the correct token", async () => {
		expect(await tryWs(`${hostEvents}?token=${TOKEN}`)).toBe("open");
	});
});

describe("listener stream (/api/stream-ws)", () => {
	it("stays open to anyone, with no token", async () => {
		expect(await tryWs(`ws://127.0.0.1:${PORT}/api/stream-ws`)).toBe("open");
	});

	it("accepts a browser whose page came from this server", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/stream-ws`, {
				headers: { origin: `http://127.0.0.1:${PORT}` },
			}),
		).toBe("open");
	});

	it("accepts a configured dev origin", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/stream-ws`, {
				headers: { origin: "http://localhost:5173" },
			}),
		).toBe("open");
	});

	// The whole point of the origin guard: a page on any other origin can open a
	// WebSocket here (WS ignores the same-origin policy) and would otherwise be
	// able to silently record whatever the host is capturing.
	it("rejects a cross-origin browser page", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/stream-ws`, {
				headers: { origin: "https://evil.example" },
			}),
		).toBe("rejected");
	});

	it("rejects an opaque origin", async () => {
		expect(
			await tryWs(`ws://127.0.0.1:${PORT}/api/stream-ws`, {
				headers: { origin: "null" },
			}),
		).toBe("rejected");
	});

	it("closes a listener that sends an oversized frame", async () => {
		const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/stream-ws`);
		await new Promise((resolve) => ws.on("open", resolve));
		const closed = new Promise<number>((resolve) =>
			ws.on("close", (code) => resolve(code)),
		);
		// Comfortably over LISTENER_MAX_PAYLOAD_BYTES (64KB).
		ws.send("x".repeat(200_000));
		// 1009 = message too big.
		expect(await closed).toBe(1009);
	});
});
