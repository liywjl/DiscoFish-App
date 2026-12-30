import { setTimeout as delay } from "node:timers/promises";

const POLL_INTERVAL_MS = 100;

export async function waitUntil(
	isDone: () => boolean,
	timeoutMs: number,
	timeoutMessage: string,
	signal?: AbortSignal,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!isDone()) {
		if (Date.now() >= deadline) throw new Error(timeoutMessage);
		await delay(POLL_INTERVAL_MS, undefined, { signal });
	}
}
