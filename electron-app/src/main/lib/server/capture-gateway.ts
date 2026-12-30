import type { HelperLink, HelperListReply } from "./helper-connection";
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

export type SourceListRoute = {
	request: "list_windows" | "list_apps";
	reply: HelperListReply;
	field: "windows" | "apps";
	cached(): unknown[];
};

type MicrophoneCapture = {
	start(deviceUID: string, channel: number): Promise<JsonRecord>;
};

export type CaptureGateway = {
	permissions(): Promise<PermissionReport>;
	requestPermission(): Promise<PermissionReport>;
	listSources(
		route: SourceListRoute,
		requestClosed: AbortSignal,
	): Promise<JsonRecord | null>;
	listMicrophones(): Promise<JsonRecord>;
	microphoneCapture: MicrophoneCapture | null;
	startCapture(command: JsonRecord): Promise<void>;
	onHelperConnected(link: HelperLink): void;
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
		async listSources(route) {
			const reply = await helper.request({ type: route.request });
			return { [route.field]: reply[route.field], helperConnected: true };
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
		onHelperConnected() {},
	};
}

export function legacyCaptureGateway(helper: HelperLink): CaptureGateway {
	// Always request fresh data from helper - the user might have opened new windows
	async function awaitFreshList(
		route: SourceListRoute,
		requestClosed: AbortSignal,
	) {
		const reply = helper.nextReply(route.reply, {
			timeoutMs: HELPER_LIST_TIMEOUT_MS,
			signal: requestClosed,
		});
		helper.send({ type: route.request });
		await reply;
	}

	return {
		permissions: async () => PERMISSIONS_NOT_REQUIRED,
		requestPermission: async () => PERMISSIONS_NOT_REQUIRED,
		async listSources(route, requestClosed) {
			helper.wake();
			if (helper.isConnected()) await awaitFreshList(route, requestClosed);
			if (requestClosed.aborted) return null;
			return {
				[route.field]: route.cached(),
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
		onHelperConnected(link) {
			link.send({ type: "list_apps" });
		},
	};
}
