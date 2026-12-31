import type { Diagnostics } from "@discofish/protocol";
import type {
	CaptureSource,
	RecorderAnswer,
} from "../../shared/recorder-messages";
import { channelsWithInput, streamIdsOf } from "../channels/channel-inputs";
import type { ServerState } from "../server-state";
import { resumeChannelCaptures } from "./capture-resume";
import { createCaptureStops } from "./capture-stops";
import { createRecorderConnection } from "./recorder-connection";
import { RecorderRequestError } from "./recorder-requests";
import type { StreamRegistry } from "./stream-registry";

const PERMISSION_PROMPT_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS: Record<CaptureSource["kind"], number> = {
	app: 20_000,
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

type RecorderDeps = {
	state: ServerState;
	streams: StreamRegistry;
	routeAudio(frame: Buffer): void;
	broadcastError(code: string, message: string): void;
	diagnostics: Diagnostics;
	macosPermissions: boolean;
	deviceCapture: boolean;
	platform: NodeJS.Platform;
	onNeeded?: () => void;
	onDisconnected?: () => void;
};

export type Recorder = ReturnType<typeof createRecorder>;

export function createRecorder({
	state,
	streams,
	routeAudio,
	broadcastError,
	diagnostics,
	macosPermissions,
	deviceCapture,
	platform,
	onNeeded,
	onDisconnected,
}: RecorderDeps) {
	const isSupported: Record<CaptureSource["kind"], boolean> = {
		app: true,
		device: deviceCapture,
		microphone: macosPermissions,
	};
	let permissionRequest: Promise<RecorderAnswer<"request_permission">> | null =
		null;

	const connection = createRecorderConnection({
		state,
		streams,
		routeAudio,
		broadcastError,
		diagnostics,
		onNeeded,
		onConnected: resumeAfterRestart,
		onDisconnected,
		onLateCapture: (streamId) => stops.stopIfUnused(streamId),
	});
	const stops = createCaptureStops({
		isCaptureInUse,
		sendStop: (streamId) => connection.send({ type: "stop_capture", streamId }),
	});

	function isCaptureInUse(streamId: string): boolean {
		return channelsWithInput(state.channels, streamId).length > 0;
	}

	function resumeAfterRestart() {
		void resumeChannelCaptures({
			channels: state.channels.values(),
			startCapture,
			isCaptureInUse,
			broadcastError,
		});
		announceChannelInputs();
	}

	// The Linux recorder records an app's row and a row for one of its streams
	// separately, so it needs to know which inputs share a channel: there, both
	// would play that stream twice.
	function announceChannelInputs() {
		if (platform !== "linux") return;
		connection.send({
			type: "channel_inputs",
			channels: Array.from(state.channels.values(), streamIdsOf),
		});
	}

	function requireSupport(kind: CaptureSource["kind"]) {
		if (isSupported[kind]) return;
		throw new RecorderRequestError(
			"unsupported_source",
			"Microphone and device capture are available on macOS.",
		);
	}

	function promptForPermission() {
		permissionRequest ??= connection
			.request({ type: "request_permission" }, PERMISSION_PROMPT_TIMEOUT_MS)
			.finally(() => {
				permissionRequest = null;
			});
		return permissionRequest;
	}

	async function startCapture(source: CaptureSource): Promise<string> {
		requireSupport(source.kind);
		const { streamId } = await connection.request(
			{ type: "start_capture", source },
			START_TIMEOUT_MS[source.kind],
		);
		return streamId;
	}

	return {
		accept: connection.accept,
		shutdown: connection.shutdown,
		announceChannelInputs,
		startCapture,
		stopCaptureIfUnused: stops.stopIfUnused,
		holdCaptures: stops.holdDuringStart,
		async permissions() {
			if (!macosPermissions) return PERMISSIONS_NOT_REQUIRED;
			const { recording } = await connection.request({
				type: "permission_status",
			});
			return { supported: true, recording };
		},
		async requestPermission() {
			if (!macosPermissions) return PERMISSIONS_NOT_REQUIRED;
			const { recording } = await promptForPermission();
			return { supported: true, recording };
		},
		listApps: () => connection.request({ type: "list_apps" }),
		async listMicrophones() {
			if (!macosPermissions) return MICROPHONES_UNSUPPORTED;
			const microphones = await connection.request({
				type: "list_microphones",
			});
			return { supported: true, ...microphones };
		},
		async listAudioDevices() {
			requireSupport("device");
			return connection.request({ type: "list_audio_devices" });
		},
	};
}
