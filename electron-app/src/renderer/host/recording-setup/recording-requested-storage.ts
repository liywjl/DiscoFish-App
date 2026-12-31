export const RECORDING_REQUESTED_KEY = "discofish.recording-requested";

export function readRecordingRequested() {
	try {
		return localStorage.getItem(RECORDING_REQUESTED_KEY) === "true";
	} catch {
		return false;
	}
}

export function rememberRecordingRequested() {
	try {
		localStorage.setItem(RECORDING_REQUESTED_KEY, "true");
	} catch {
		/* Storage may be unavailable. */
	}
}
