import type { ChannelInput } from "../../../shared/channel-input";
import type { CaptureGateway } from "./capture-gateway";
import type { ChannelState } from "./state-types";

type ResumeDeps = {
	channels: Iterable<ChannelState>;
	gateway: Pick<CaptureGateway, "startCapture">;
	isCaptureInUse(streamId: string): boolean;
	broadcastError(code: string, message: string): void;
};

type ResumeOutcome = { input: ChannelInput; hasFailed: boolean };

async function resumeInput(
	input: ChannelInput,
	gateway: ResumeDeps["gateway"],
): Promise<ResumeOutcome> {
	if (!input.source) return { input, hasFailed: false };
	try {
		await gateway.startCapture(input.source);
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

// A helper that crashes and restarts comes back with nothing running, while the
// channels still list their inputs, so listeners would stay silent for good.
export async function resumeChannelCaptures({
	channels,
	gateway,
	isCaptureInUse,
	broadcastError,
}: ResumeDeps): Promise<void> {
	const inputs = new Map<string, ChannelInput>();
	for (const channel of channels) {
		for (const input of channel.inputDetails ?? []) {
			inputs.set(input.streamId, input);
		}
	}
	const outcomes = await Promise.all(
		[...inputs.values()].map((input) => resumeInput(input, gateway)),
	);
	const silentInputs = outcomes
		.filter(
			({ input, hasFailed }) => hasFailed && isCaptureInUse(input.streamId),
		)
		.map(({ input }) => input);
	if (silentInputs.length === 0) return;
	broadcastError("capture_resume_failed", describeSilentInputs(silentInputs));
}
