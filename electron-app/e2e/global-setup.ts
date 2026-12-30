// `npm run dev` starts two things: Vite on 5173, and — a moment later, once
// Electron has booted — the audio server on 3456. Playwright's webServer block
// can only wait on one port, and it has to be Vite's: that is the port the
// command owns from the start, and waiting on 3456 instead lets a stale Electron
// left over from an earlier run masquerade as "everything is ready" while Vite
// is never started at all.
//
// So Playwright waits for Vite, and this waits for the app. Without it, whichever
// test happened to run first would intermittently fail with ECONNREFUSED against
// 3456 — which is exactly what it did.

const API_ORIGIN = "http://127.0.0.1:3456";
const TIMEOUT_MS = 120_000;
const POLL_MS = 250;

export default async function globalSetup() {
	const deadline = Date.now() + TIMEOUT_MS;

	while (Date.now() < deadline) {
		try {
			// Any response means the server is listening. 403 is the expected one:
			// this endpoint is behind the control token, which the test runner
			// deliberately does not have.
			await fetch(`${API_ORIGIN}/api/host/info`, {
				signal: AbortSignal.timeout(2000),
			});
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, POLL_MS));
		}
	}

	throw new Error(
		`Audio server never came up on ${API_ORIGIN} within ${TIMEOUT_MS}ms. ` +
			"The Electron app failed to start — check the [WebServer] output above.",
	);
}
