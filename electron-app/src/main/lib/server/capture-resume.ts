import type { ChannelInput } from "../../../shared/channel-input";
import type { CaptureGateway } from "./capture-gateway";
import type { HelperLink } from "./helper-connection";
import type { JsonRecord } from "./json-record";
import type { ChannelState } from "./state-types";

const WINDOW_STREAM_ID = /^window_(\d+)$/;
const LABEL_SEPARATOR = " - ";

type ResumeDeps = {
	channels: Iterable<ChannelState>;
	gateway: Pick<CaptureGateway, "startCapture" | "microphoneCapture">;
	helper: Pick<HelperLink, "requestDevice">;
	isCaptureInUse(streamId: string): boolean;
	broadcastError(code: string, message: string): void;
};

type ResumeOutcome = { input: ChannelInput; error?: unknown };

// Inputs store the "app - title" label, not the fields it was built from. The
// helper finds the window by id and uses the rest only to label the stream.
function windowCaptureCommand(input: ChannelInput): JsonRecord | null {
	const windowId = WINDOW_STREAM_ID.exec(input.streamId)?.[1];
	if (!windowId) return null;
	const separatorAt = input.name.indexOf(LABEL_SEPARATOR);
	const hasTitle = separatorAt > 0;
	return {
		type: "start_window_capture",
		windowID: Number(windowId),
		ownerPID: input.pid,
		ownerAppName: hasTitle ? input.name.slice(0, separatorAt) : input.name,
		windowTitle: hasTitle
			? input.name.slice(separatorAt + LABEL_SEPARATOR.length)
			: input.name,
	};
}

async function resumeDevice(
	{ deviceUID, firstChannel }: NonNullable<ChannelInput["deviceCapture"]>,
	helper: ResumeDeps["helper"],
) {
	const { error } = await helper.requestDevice("start_device_capture", {
		deviceUID,
		firstChannel,
	});
	if (error) throw new Error(error);
}

async function resumeInput(
	input: ChannelInput,
	{ gateway, helper }: ResumeDeps,
): Promise<void> {
	if (input.microphone) {
		const { deviceUID, channel } = input.microphone;
		await gateway.microphoneCapture?.start(deviceUID, channel);
		return;
	}
	if (input.deviceCapture) {
		await resumeDevice(input.deviceCapture, helper);
		return;
	}
	const command = windowCaptureCommand(input);
	if (command) await gateway.startCapture(command);
}

async function attemptResume(
	input: ChannelInput,
	deps: ResumeDeps,
): Promise<ResumeOutcome> {
	try {
		await resumeInput(input, deps);
		return { input };
	} catch (error) {
		console.warn(`[server] could not resume ${input.streamId}:`, error);
		return { input, error };
	}
}

function describeSilentInputs(inputs: ChannelInput[]): string {
	const names = inputs.map((input) => input.name).join(", ");
	return `Audio capture restarted, but these inputs are still silent: ${names}. Remove them and add them again.`;
}

// A helper that crashes and restarts comes back with nothing running, while the
// channels still list their inputs, so listeners would stay silent for good.
export async function resumeChannelCaptures(deps: ResumeDeps): Promise<void> {
	const inputs = new Map<string, ChannelInput>();
	for (const channel of deps.channels) {
		for (const input of channel.inputDetails ?? []) {
			inputs.set(input.streamId, input);
		}
	}
	const outcomes = await Promise.all(
		[...inputs.values()].map((input) => attemptResume(input, deps)),
	);
	const silentInputs = outcomes
		.filter(({ input, error }) => error && deps.isCaptureInUse(input.streamId))
		.map(({ input }) => input);
	if (silentInputs.length === 0) return;
	deps.broadcastError(
		"capture_resume_failed",
		describeSilentInputs(silentInputs),
	);
}
