import type { ChannelInput } from "../../shared/channel-input";
import type { CaptureSource } from "../../shared/recorder-messages";
import type { ChannelState } from "../server-state";

type ResumeDeps = {
	channels: Iterable<ChannelState>;
	startCapture(source: CaptureSource): Promise<string>;
	isCaptureInUse(streamId: string): boolean;
	broadcastError(code: string, message: string): void;
};

type ResumeOutcome = { input: ChannelInput; hasFailed: boolean };

async function resumeInput(
	input: ChannelInput,
	startCapture: ResumeDeps["startCapture"],
): Promise<ResumeOutcome> {
	if (!input.source) return { input, hasFailed: false };
	try {
		await startCapture(input.source);
		return { input, hasFailed: false };
	} catch (error) {
		console.warn(`[server] could not resume ${input.streamId}:`, error);
		return { input, hasFailed: true };
	}
}

function describeSilentInputs(inputs: ChannelInput[]): string {
	const names = inputs.map((input) => input.name).join(", ");
	return `Audio capture restarted, but these inputs are still silent: ${names}. Remove them and add them again.`;
}

// A recorder that crashes and restarts comes back with nothing running, while the
// channels still list their inputs, so listeners would stay silent for good.
export async function resumeChannelCaptures({
	channels,
	startCapture,
	isCaptureInUse,
	broadcastError,
}: ResumeDeps): Promise<void> {
	const inputs = new Map<string, ChannelInput>();
	for (const channel of channels) {
		for (const input of channel.inputs) {
			inputs.set(input.streamId, input);
		}
	}
	const outcomes = await Promise.all(
		[...inputs.values()].map((input) => resumeInput(input, startCapture)),
	);
	const silentInputs = outcomes
		.filter(
			({ input, hasFailed }) => hasFailed && isCaptureInUse(input.streamId),
		)
		.map(({ input }) => input);
	if (silentInputs.length === 0) return;
	broadcastError("capture_resume_failed", describeSilentInputs(silentInputs));
}
