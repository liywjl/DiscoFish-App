import { expect, test } from "@playwright/test";
import NodeWebSocket from "ws";

const API_BASE = "http://127.0.0.1:3456";

// This file used to assert the host API's response shapes over plain HTTP.
// It can't any more, and that is the point: /api/host/* now requires the
// per-launch control token, which reaches the genuine host window over IPC and
// nowhere else. A plain HTTP client — which is what Playwright's `request`
// fixture is — has no way to get one, exactly like a LAN device or a P2P peer.
//
// So the shape assertions moved to src/main/lib/server.host-api.test.ts, where
// the server can be built with a known token, and what's verified here is the
// property that actually needs the real packaged app to be meaningful: the gate
// is on, on every host endpoint, in a genuinely running DiscoFish.

const HOST_ENDPOINTS = [
	{ method: "GET", path: "/api/host/info" },
	{ method: "GET", path: "/api/host/app-meta" },
	{ method: "GET", path: "/api/host/windows" },
	{ method: "GET", path: "/api/host/apps" },
	{ method: "GET", path: "/api/host/streams" },
	{ method: "GET", path: "/api/host/channels" },
	{ method: "GET", path: "/api/host/audio-levels" },
	{ method: "GET", path: "/api/host/perf" },
	{ method: "GET", path: "/api/host/p2p" },
	{ method: "POST", path: "/api/host/start" },
	{ method: "POST", path: "/api/host/stop" },
	{ method: "POST", path: "/api/host/start-window" },
	{ method: "POST", path: "/api/host/stop-window" },
	{ method: "POST", path: "/api/host/p2p" },
	{ method: "POST", path: "/api/host/p2p/reset-code" },
] as const;

test.describe("Host control API is gated", () => {
	for (const { method, path } of HOST_ENDPOINTS) {
		test(`${method} ${path} refuses an unauthenticated caller`, async ({
			request,
		}) => {
			const response =
				method === "GET"
					? await request.get(`${API_BASE}${path}`)
					: await request.post(`${API_BASE}${path}`, { data: {} });

			expect(response.status()).toBe(403);
		});
	}

	test("a wrong token is refused too", async ({ request }) => {
		const response = await request.get(`${API_BASE}/api/host/streams`, {
			headers: { "x-control-token": "b".repeat(64) },
		});
		expect(response.status()).toBe(403);
	});
});

function upgradeStatus(url: string) {
	return new Promise<number>((resolve, reject) => {
		const socket = new NodeWebSocket(url, { handshakeTimeout: 5000 });
		socket.once("unexpected-response", (_request, response) => {
			resolve(response.statusCode ?? 0);
			socket.terminate();
		});
		socket.once("open", () => {
			socket.terminate();
			resolve(101);
		});
		socket.once("error", reject);
	});
}

test("the host events socket refuses an unauthenticated caller", async () => {
	const hostEvents = `${API_BASE.replace("http", "ws")}/api/host/events-ws`;
	expect(await upgradeStatus(hostEvents)).toBe(403);
	expect(await upgradeStatus(`${hostEvents}?token=${"b".repeat(64)}`)).toBe(
		403,
	);
});

test.describe("Listener surface stays reachable", () => {
	// Gating /api/host must not affect playback. Asserting on the listener page
	// itself is not possible here: under `npm run dev` the UI is served by Vite
	// and Express only serves the built renderer in a packaged build, so `/`
	// legitimately 404s. The hardening headers are covered against a real server
	// in src/main/lib/server.auth.test.ts. What is checkable here is that the
	// token gate is scoped to /api/host and hasn't swallowed anything else.
	test("the hardening headers are present on non-host routes", async ({
		request,
	}) => {
		const response = await request.get(`${API_BASE}/`);
		expect(response.headers()["x-content-type-options"]).toBe("nosniff");
		expect(response.headers()["referrer-policy"]).toBe("no-referrer");
	});
});
