import { useCallback, useEffect, useState } from "react";
import type { AudioInputDevice } from "../../../shared/recorder-messages";
import { hostFetch } from "../../server-api/host-api";
import { errorMessage } from "../requests/read-error";

const DEVICES_ERROR = "Could not read audio devices";

async function readAudioInputDevices(
	signal: AbortSignal,
): Promise<AudioInputDevice[]> {
	const response = await hostFetch("/api/host/audio-devices", { signal });
	const data = await response.json();
	if (!response.ok) throw new Error(data.error ?? DEVICES_ERROR);
	return data.devices ?? [];
}

export function useAudioInputDevices(enabled: boolean) {
	const [devices, setDevices] = useState<AudioInputDevice[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");

	const load = useCallback(() => {
		const controller = new AbortController();
		setLoading(true);
		setError("");
		readAudioInputDevices(controller.signal)
			.then((next) => {
				if (!controller.signal.aborted) setDevices(next);
			})
			.catch((failure) => {
				if (!controller.signal.aborted)
					setError(errorMessage(failure, DEVICES_ERROR));
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false);
			});
		return controller;
	}, []);

	useEffect(() => {
		if (!enabled) return;
		const controller = load();
		return () => controller.abort();
	}, [enabled, load]);

	return { devices, loading, error, retry: load };
}
