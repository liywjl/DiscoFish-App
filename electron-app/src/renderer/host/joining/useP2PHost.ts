import { useCallback, useEffect, useRef, useState } from "react";
import type { P2PStatus } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";
import { errorMessage, readError } from "../requests/read-error";
import { usePolling } from "../requests/usePolling";

const PEER_POLL_MS = 5000;

async function postP2P(path: string, fallback: string, body?: unknown) {
	const res = await hostFetch(path, {
		method: "POST",
		headers: body ? { "Content-Type": "application/json" } : undefined,
		body: body ? JSON.stringify(body) : undefined,
	});
	if (!res.ok) throw new Error(await readError(res, fallback));
	return (await res.json()) as P2PStatus;
}

export type P2PHost = ReturnType<typeof useP2PHost>;

export function useP2PHost(active: boolean) {
	const [status, setStatus] = useState<P2PStatus | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const activationAttempted = useRef(false);
	const statusVersion = useRef(0);
	const hostEnabled = status?.host?.enabled ?? false;

	const readStatus = useCallback(async (signal?: AbortSignal) => {
		const startedAtVersion = statusVersion.current;
		const res = await hostFetch("/api/host/p2p", { signal });
		if (!res.ok) throw new Error(`API request failed: ${res.status}`);
		const next = (await res.json()) as P2PStatus;
		// A read that began before an action can carry a pairing code just revoked.
		const isOutdated = startedAtVersion !== statusVersion.current;
		if (!signal?.aborted && !isOutdated) setStatus(next);
	}, []);

	const reload = useCallback(async () => {
		setError(null);
		try {
			await readStatus();
		} catch (e: unknown) {
			setError(errorMessage(e, "Failed to load P2P state"));
		}
	}, [readStatus]);

	useEffect(() => {
		void reload();
	}, [reload]);

	usePolling(readStatus, {
		intervalMs: PEER_POLL_MS,
		enabled: hostEnabled,
		runImmediately: false,
	});

	const runAction = useCallback(
		async (action: () => Promise<P2PStatus>, fallback: string) => {
			setBusy(true);
			setError(null);
			statusVersion.current++;
			try {
				setStatus(await action());
				statusVersion.current++;
			} catch (e: unknown) {
				setError(errorMessage(e, fallback));
			} finally {
				setBusy(false);
			}
		},
		[],
	);

	const toggleHost = useCallback(
		(enabled: boolean) =>
			runAction(
				() => postP2P("/api/host/p2p", "Could not toggle P2P", { enabled }),
				"Could not toggle P2P",
			),
		[runAction],
	);

	const resetCode = useCallback(
		() =>
			runAction(
				() => postP2P("/api/host/p2p/reset-code", "Could not reset code"),
				"Could not reset code",
			),
		[runAction],
	);

	useEffect(() => {
		if (!active) {
			activationAttempted.current = false;
			return;
		}
		if (!status || busy || activationAttempted.current) return;
		activationAttempted.current = true;
		if (status.supported && !status.host?.enabled) void toggleHost(true);
	}, [active, status, busy, toggleHost]);

	return { status, busy, error, hostEnabled, reload, toggleHost, resetCode };
}
