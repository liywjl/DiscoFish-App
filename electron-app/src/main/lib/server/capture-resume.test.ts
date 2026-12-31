import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelInput } from "../../../shared/channel-input";
import type { CaptureSource } from "../../../shared/recorder-messages";
import { resumeChannelCaptures } from "./capture-resume";

const windowInput: ChannelInput = {
	streamId: "window_7",
	name: "Player - Mix",
	pid: 42,
	source: {
		kind: "window",
		windowID: 7,
		title: "Mix",
		ownerPID: 42,
		ownerAppName: "Player",
	},
};
const deviceInput: ChannelInput = {
	streamId: "device_3_1",
	name: "Loopback",
	pid: 0,
	source: { kind: "device", deviceUID: "loopback", firstChannel: 1 },
};

function setup(inputs: ChannelInput[]) {
	const startCapture = vi.fn(async (_source: CaptureSource) => "window_7");
	const broadcastError = vi.fn();
	const deps = {
		channels: [
			{
				id: "red",
				name: "Red",
				inputs: [],
				streamIds: inputs.map((input) => input.streamId),
				inputDetails: inputs,
				clients: new Set<never>(),
			},
		],
		gateway: { startCapture },
		isCaptureInUse: () => true,
		broadcastError,
	};
	return { deps, startCapture, broadcastError };
}

describe("resumeChannelCaptures", () => {
	beforeEach(() => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("says nothing when every input resumes", async () => {
		const { deps, broadcastError } = setup([windowInput, deviceInput]);

		await resumeChannelCaptures(deps);

		expect(broadcastError).not.toHaveBeenCalled();
	});

	it("names a window that could not be resumed", async () => {
		const { deps, startCapture, broadcastError } = setup([windowInput]);
		startCapture.mockRejectedValue(new Error("Window not found"));

		await resumeChannelCaptures(deps);

		expect(broadcastError).toHaveBeenCalledExactlyOnceWith(
			"capture_resume_failed",
			expect.stringContaining("Player - Mix"),
		);
	});

	it("reports every silent input in one message", async () => {
		const { deps, startCapture, broadcastError } = setup([
			windowInput,
			deviceInput,
		]);
		startCapture.mockRejectedValue(new Error("No longer available"));

		await resumeChannelCaptures(deps);

		expect(broadcastError).toHaveBeenCalledExactlyOnceWith(
			"capture_resume_failed",
			expect.stringContaining("Player - Mix, Loopback"),
		);
	});

	it("stays quiet about an input removed while it was resuming", async () => {
		const { deps, startCapture, broadcastError } = setup([windowInput]);
		startCapture.mockRejectedValue(new Error("Stopped"));

		await resumeChannelCaptures({ ...deps, isCaptureInUse: () => false });

		expect(broadcastError).not.toHaveBeenCalled();
	});
});
