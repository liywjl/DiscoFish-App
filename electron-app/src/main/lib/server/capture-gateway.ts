import type { WindowInfo } from "../../../shared/host-payloads";
import type { HelperLink } from "./helper-connection";
import type { JsonRecord } from "./json-record";

const HELPER_LIST_TIMEOUT_MS = 3000;
const CAPTURE_START_TIMEOUT_MS = 20_000;
const PERMISSION_PROMPT_TIMEOUT_MS = 60_000;

const PERMISSIONS_NOT_REQUIRED = {
	supported: false,
	recording: "not-required",
};
const MICROPHONES_UNSUPPORTED = {
	supported: false,
	devices: [],
	activeStreamIds: [],
};

export type PermissionReport = { supported: boolean; recording: unknown };

type MicrophoneCapture = {
	start(deviceUID: string, channel: number): Promise<JsonRecord>;
};

export type CaptureGateway = {
	permissions(): Promise<PermissionReport>;
	requestPermission(): Promise<PermissionReport>;
	listWindows(requestClosed: AbortSignal): Promise<JsonRecord | null>;
	listMicrophones(): Promise<JsonRecord>;
	microphoneCapture: MicrophoneCapture | null;
	startCapture(command: JsonRecord): Promise<void>;
};

export function permissionedCaptureGateway(helper: HelperLink): CaptureGateway {
	let permissionRequest: Promise<JsonRecord> | null = null;

	function promptForPermission() {
		permissionRequest ??= helper
			.request({ type: "request_permission" }, PERMISSION_PROMPT_TIMEOUT_MS)
			.finally(() => {
				permissionRequest = null;
			});
		return permissionRequest;
	}

	return {
		async permissions() {
			const reply = await helper.request({ type: "permission_status" });
			return { supported: true, recording: reply.recording };
		},
		async requestPermission() {
			const reply = await promptForPermission();
			return { supported: true, recording: reply.recording };
		},
		async listWindows() {
			const reply = await helper.request({ type: "list_windows" });
			return { windows: reply.windows, helperConnected: true };
		},
		async listMicrophones() {
			const reply = await helper.request({ type: "list_microphones" });
			return {
				supported: true,
				devices: reply.devices,
				permission: reply.permission,
				activeStreamIds: reply.activeStreamIds,
			};
		},
		microphoneCapture: {
			start: (deviceUID, channel) =>
				helper.request(
					{ type: "start_microphone_capture", deviceUID, channel },
					PERMISSION_PROMPT_TIMEOUT_MS,
				),
		},
		async startCapture(command) {
			await helper.request(command, CAPTURE_START_TIMEOUT_MS);
		},
	};
}

export function legacyCaptureGateway(
	helper: HelperLink,
	cachedWindows: () => WindowInfo[],
): CaptureGateway {
	// Always request fresh data from helper - the user might have opened new windows
	async function awaitFreshWindows(requestClosed: AbortSignal) {
		const reply = helper.nextReply("windows_list", {
			timeoutMs: HELPER_LIST_TIMEOUT_MS,
			signal: requestClosed,
		});
		helper.send({ type: "list_windows" });
		await reply;
	}

	return {
		permissions: async () => PERMISSIONS_NOT_REQUIRED,
		requestPermission: async () => PERMISSIONS_NOT_REQUIRED,
		async listWindows(requestClosed) {
			helper.wake();
			if (helper.isConnected()) await awaitFreshWindows(requestClosed);
			if (requestClosed.aborted) return null;
			return {
				windows: cachedWindows(),
				helperConnected: helper.isConnected(),
			};
		},
		listMicrophones: async () => MICROPHONES_UNSUPPORTED,
		microphoneCapture: null,
		async startCapture(command) {
			// A send with no helper is dropped: the input would join its channel and
			// the request succeed, with nothing ever captured.
			if (!helper.isConnected()) {
				throw new Error("The audio helper is still starting. Try again.");
			}
			helper.send(command);
		},
	};
}
