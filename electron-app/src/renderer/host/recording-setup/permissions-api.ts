import type {
	CapturePermissionStatus,
	RecordingAccess,
} from "../../../shared/permissions";
import { hostFetch } from "../../server-api/host-api";

const CHECK_TIMEOUT_MS = 10000;
const REQUEST_TIMEOUT_MS = 65000;
const KNOWN_RECORDING_STATES: readonly RecordingAccess[] = [
	"granted",
	"missing",
	"unavailable",
	"not-required",
];

export type PermissionReading = {
	status: CapturePermissionStatus;
	ok: boolean;
};

function isKnownRecordingState(value: unknown): value is RecordingAccess {
	return KNOWN_RECORDING_STATES.includes(value as RecordingAccess);
}

export function unavailableStatus(error?: string): CapturePermissionStatus {
	return { supported: true, recording: "unavailable", error };
}

export function sameStatus(
	a: CapturePermissionStatus,
	b: CapturePermissionStatus,
) {
	return (
		a.supported === b.supported &&
		a.recording === b.recording &&
		a.error === b.error
	);
}

export async function fetchPermissionStatus({
	request,
}: {
	request: boolean;
}): Promise<PermissionReading> {
	const response = await hostFetch(
		request ? "/api/host/permissions/request" : "/api/host/permissions",
		{
			method: request ? "POST" : "GET",
			signal: AbortSignal.timeout(
				request ? REQUEST_TIMEOUT_MS : CHECK_TIMEOUT_MS,
			),
		},
	);
	const status = (await response.json()) as CapturePermissionStatus;
	if (!isKnownRecordingState(status.recording))
		throw new Error(
			"Could not check recording access. Restart DiscoFish to try again.",
		);
	return { status, ok: response.ok };
}
