import { z } from "zod";

const MAX_MICROPHONE_INPUT = 256;
const MAX_DEVICE_CHANNEL = 255;

const windowSource = z.object({
	kind: z.literal("window"),
	windowID: z.number().int().nonnegative(),
	title: z.string(),
	ownerPID: z.number().int().nonnegative(),
	ownerAppName: z.string(),
});

const microphoneSource = z.object({
	kind: z.literal("microphone"),
	deviceUID: z.string().min(1),
	channel: z.number().int().min(1).max(MAX_MICROPHONE_INPUT),
});

function startsStereoPair(channel: number) {
	return channel % 2 === 1;
}

const deviceSource = z.object({
	kind: z.literal("device"),
	deviceUID: z.string().min(1),
	firstChannel: z
		.number()
		.int()
		.min(1)
		.max(MAX_DEVICE_CHANNEL)
		.refine(startsStereoPair),
});

export const captureSourceSchema = z.discriminatedUnion("kind", [
	windowSource,
	microphoneSource,
	deviceSource,
]);

const windowInfo = z.object({
	windowID: z.number().int().nonnegative(),
	title: z.string(),
	ownerPID: z.number().int().nonnegative(),
	ownerAppName: z.string(),
	bundleId: z.string().optional(),
	icon: z.string().optional(),
});

const audioInputDevice = z.object({
	id: z.number(),
	uid: z.string(),
	name: z.string(),
	channelCount: z.number(),
});

const recordingAccess = z.object({ recording: z.enum(["granted", "missing"]) });

export const recorderAnswers = {
	permission_status: recordingAccess,
	request_permission: recordingAccess,
	list_windows: z.object({ windows: z.array(windowInfo) }),
	list_microphones: z.object({
		devices: z.array(audioInputDevice),
		activeStreamIds: z.array(z.string()),
		permission: z.enum(["not-determined", "granted", "denied", "restricted"]),
	}),
	list_audio_devices: z.object({ devices: z.array(audioInputDevice) }),
	start_capture: z.object({ streamId: z.string().min(1) }),
};

export const recorderRequest = z.discriminatedUnion("type", [
	z.object({ type: z.literal("permission_status") }),
	z.object({ type: z.literal("request_permission") }),
	z.object({ type: z.literal("list_windows") }),
	z.object({ type: z.literal("list_microphones") }),
	z.object({ type: z.literal("list_audio_devices") }),
	z.object({ type: z.literal("start_capture"), source: captureSourceSchema }),
]);

export const recorderInstruction = z.discriminatedUnion("type", [
	z.object({ type: z.literal("stop_capture"), streamId: z.string() }),
	z.object({
		type: z.literal("channel_inputs"),
		channels: z.array(z.array(z.string())),
	}),
]);

export const recorderEvent = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("register_stream"),
		streamId: z.string().min(1),
		appName: z.string(),
		appPid: z.number(),
	}),
	z.object({ type: z.literal("stop_stream"), streamId: z.string() }),
	z.object({
		type: z.literal("capture_error"),
		code: z.string(),
		error: z.string(),
	}),
]);

export type CaptureSource = z.infer<typeof captureSourceSchema>;
export type MicrophoneSource = Extract<CaptureSource, { kind: "microphone" }>;
export type DeviceSource = Extract<CaptureSource, { kind: "device" }>;
export type WindowInfo = z.infer<typeof windowInfo>;
export type AudioInputDevice = z.infer<typeof audioInputDevice>;
export type MicrophoneAccess = z.infer<
	typeof recorderAnswers.list_microphones
>["permission"];
export type RecorderRequest = z.infer<typeof recorderRequest>;
export type RecorderInstruction = z.infer<typeof recorderInstruction>;
export type RecorderEvent = z.infer<typeof recorderEvent>;
export type RecorderAnswer<Type extends RecorderRequest["type"]> = z.infer<
	(typeof recorderAnswers)[Type]
>;
