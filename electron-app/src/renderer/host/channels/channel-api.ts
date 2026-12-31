import type { StartCaptureBody } from "../../../shared/channel-input";
import type { ChannelSnapshot } from "../../../shared/host-payloads";
import { hostFetch } from "../../server-api/host-api";

const REQUEST_TIMEOUT_MS = 10000;
// Starting a capture can sit behind a macOS permission prompt, which the host
// waits 60 seconds for. Giving up sooner reports a failure while the host carries
// on and attaches the input anyway.
const CAPTURE_START_TIMEOUT_MS = 65_000;

async function request(
	endpoint: string,
	{
		body,
		signal,
		timeoutMs = REQUEST_TIMEOUT_MS,
	}: { body?: unknown; signal?: AbortSignal; timeoutMs?: number },
) {
	const timeout = AbortSignal.timeout(timeoutMs);
	const response = await hostFetch(`/api/host/${endpoint}`, {
		method: body === undefined ? "GET" : "POST",
		headers: { "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const result = await response.json();
	if (!response.ok)
		throw new Error(result.error ?? "Could not update channels.");
	return result;
}

export function readChannels(signal?: AbortSignal): Promise<ChannelSnapshot> {
	return request("channels", { signal });
}

export function sendChannelCommand(command: unknown, signal?: AbortSignal) {
	return request("channel-command", { body: command, signal });
}

export function startCapture(
	body: StartCaptureBody,
): Promise<{ streamId: string }> {
	return request("start-capture", {
		body,
		timeoutMs: CAPTURE_START_TIMEOUT_MS,
	});
}

export function stopCapture(channelId: string, streamId: string) {
	return request("stop", { body: { channelId, streamId } });
}
