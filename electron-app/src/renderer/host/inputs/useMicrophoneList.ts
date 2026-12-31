import { useState } from "react";
import type {
	AudioInputDevice,
	MicrophoneAccess,
} from "../../../shared/recorder-messages";
import { hostFetch } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";
import { isStructurallyEqual } from "../requests/structural-equal";
import { usePolling } from "../requests/usePolling";

const MICROPHONE_POLL_MS = 3000;
const MICROPHONE_TIMEOUT_MS = 10000;

export type MicrophoneList = {
	devices: AudioInputDevice[];
	permission: MicrophoneAccess;
	activeStreamIds: string[];
};

async function readMicrophoneList(
	signal: AbortSignal,
): Promise<MicrophoneList> {
	const response = await hostFetch("/api/host/microphones", {
		signal: AbortSignal.any([
			signal,
			AbortSignal.timeout(MICROPHONE_TIMEOUT_MS),
		]),
	});
	const data = await response.json();
	if (!response.ok)
		throw new Error(data.error ?? "Could not find microphones.");
	return {
		devices: data.devices ?? [],
		permission: data.permission,
		activeStreamIds: data.activeStreamIds ?? [],
	};
}

export function useMicrophoneList() {
	const [list, setList] = useState<MicrophoneList | null>(null);
	const [listError, setListError] = useState("");
	const refresh = usePolling(
		async (signal) => {
			try {
				const next = await readMicrophoneList(signal);
				if (signal.aborted) return;
				setList((previous) =>
					isStructurallyEqual(previous, next) ? previous : next,
				);
				setListError("");
			} catch (error) {
				if (!signal.aborted)
					setListError(errorMessage(error, "Could not find microphones."));
			}
		},
		{
			intervalMs: MICROPHONE_POLL_MS,
			pauseWhenHidden: true,
			refreshOnFocus: true,
		},
	);
	return { list, listError, refresh };
}
