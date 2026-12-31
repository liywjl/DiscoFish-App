import type {
	CaptureSource,
	RecorderAnswer,
} from "../../../shared/recorder-messages";
import type { HelperLink } from "./helper-connection";
import { HelperRequestError } from "./helper-requests";

const PERMISSION_PROMPT_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS: Record<CaptureSource["kind"], number> = {
	window: 20_000,
	device: PERMISSION_PROMPT_TIMEOUT_MS,
	microphone: PERMISSION_PROMPT_TIMEOUT_MS,
};

const PERMISSIONS_NOT_REQUIRED = {
	supported: false,
	recording: "not-required",
};
const MICROPHONES_UNSUPPORTED = {
	supported: false,
	devices: [],
	activeStreamIds: [],
};

type CaptureCapabilities = {
	macosPermissions: boolean;
	deviceCapture: boolean;
};

type RecordingAccess = RecorderAnswer<"request_permission">;

export type CaptureGateway = ReturnType<typeof createCaptureGateway>;

export function createCaptureGateway(
	helper: Pick<HelperLink, "request">,
	{ macosPermissions, deviceCapture }: CaptureCapabilities,
) {
	const isSupported: Record<CaptureSource["kind"], boolean> = {
		window: true,
		device: deviceCapture,
		microphone: macosPermissions,
	};
	let permissionRequest: Promise<RecordingAccess> | null = null;

	function requireSupport(kind: CaptureSource["kind"]) {
		if (isSupported[kind]) return;
		throw new HelperRequestError(
			"unsupported_source",
			"Microphone and device capture are available on macOS.",
		);
	}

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
			if (!macosPermissions) return PERMISSIONS_NOT_REQUIRED;
			const { recording } = await helper.request({ type: "permission_status" });
			return { supported: true, recording };
		},
		async requestPermission() {
			if (!macosPermissions) return PERMISSIONS_NOT_REQUIRED;
			const { recording } = await promptForPermission();
			return { supported: true, recording };
		},
		listWindows: () => helper.request({ type: "list_windows" }),
		async listMicrophones() {
			if (!macosPermissions) return MICROPHONES_UNSUPPORTED;
			const microphones = await helper.request({ type: "list_microphones" });
			return { supported: true, ...microphones };
		},
		async listAudioDevices() {
			requireSupport("device");
			return helper.request({ type: "list_audio_devices" });
		},
		async startCapture(source: CaptureSource): Promise<string> {
			requireSupport(source.kind);
			const { streamId } = await helper.request(
				{ type: "start_capture", source },
				START_TIMEOUT_MS[source.kind],
			);
			return streamId;
		},
	};
}
