import { useCallback, useRef, useState } from "react";
import type { HostChannel } from "../../../shared/host-payloads";
import { errorMessage } from "../requests/read-error";
import { keepEqualItems } from "../requests/structural-equal";
import { usePolling } from "../requests/usePolling";
import { readChannels, sendChannelCommand } from "./channel-api";
import type { Channel } from "./channel-types";

type FailureReporter = "banner" | "caller";

export const CHANNEL_POLL_MS = 1000;

function toChannel(channel: HostChannel): Channel {
	return {
		id: channel.id,
		name: channel.name,
		theme: channel.theme,
		inputs: channel.inputDetails,
		listeners: channel.listenerCount,
	};
}

export function useChannelSync() {
	const [channels, setChannels] = useState<Channel[]>([]);
	const [listenerCount, setListenerCount] = useState<number>();
	const [isLoadingChannels, setIsLoadingChannels] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const latestRead = useRef(0);
	const initialized = useRef(false);
	const pendingChanges = useRef(0);
	const changeQueue = useRef(Promise.resolve());

	const refresh = useCallback(async (signal?: AbortSignal) => {
		const read = ++latestRead.current;
		let snapshot = await readChannels(signal);
		if (read !== latestRead.current) return;
		if (!initialized.current) {
			if (snapshot.channels.length === 0) {
				await sendChannelCommand({ action: "initialize" }, signal);
				snapshot = await readChannels(signal);
				if (read !== latestRead.current) return;
			}
			initialized.current = true;
		}
		const next = snapshot.channels.map(toChannel);
		setChannels((previous) =>
			keepEqualItems(previous, next, (channel) => channel.id),
		);
		setListenerCount(snapshot.listenerCount);
		setIsLoadingChannels(false);
	}, []);

	usePolling(
		async (signal) => {
			if (pendingChanges.current) return;
			try {
				await refresh(signal);
			} catch (failure) {
				if (!signal.aborted)
					setError(errorMessage(failure, "Could not load channels."));
			}
		},
		{ intervalMs: CHANNEL_POLL_MS },
	);

	const change = useCallback(
		(
			operation: () => Promise<unknown>,
			failureShownBy: FailureReporter = "banner",
		) => {
			pendingChanges.current++;
			latestRead.current++;
			const result = changeQueue.current.then(async () => {
				try {
					await operation();
					await refresh();
					setError(null);
				} catch (failure) {
					if (failureShownBy === "banner")
						setError(errorMessage(failure, "Could not update channels."));
					throw failure;
				} finally {
					pendingChanges.current--;
				}
			});
			changeQueue.current = result.catch(() => {});
			return result;
		},
		[refresh],
	);

	const dismissError = useCallback(() => setError(null), []);

	return {
		channels,
		listenerCount,
		isLoadingChannels,
		error,
		dismissError,
		change,
	};
}
