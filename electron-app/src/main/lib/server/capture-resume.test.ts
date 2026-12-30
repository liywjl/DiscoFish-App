import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelInput } from "../../../shared/channel-input";
import { resumeChannelCaptures } from "./capture-resume";

const windowInput: ChannelInput = {
	streamId: "window_7",
	name: "Player - Mix",
	pid: 42,
};
const deviceInput: ChannelInput = {
	streamId: "device_3_1",
	name: "Loopback",
	pid: 0,
	deviceCapture: { deviceUID: "loopback", firstChannel: 1 },
};

function setup(inputs: ChannelInput[]) {
	const startCapture = vi.fn(async () => undefined);
	const requestDevice = vi.fn(async () => ({}));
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
		gateway: { startCapture, microphoneCapture: null },
		helper: { requestDevice },
		isCaptureInUse: () => true,
		broadcastError,
	};
	return { deps, startCapture, requestDevice, broadcastError };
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

	it("names a device the helper refused in its reply", async () => {
		const { deps, requestDevice, broadcastError } = setup([deviceInput]);
		requestDevice.mockResolvedValue({ error: "Device is no longer available" });

		await resumeChannelCaptures(deps);

		expect(broadcastError).toHaveBeenCalledExactlyOnceWith(
			"capture_resume_failed",
			expect.stringContaining("Loopback"),
		);
	});

	it("reports every silent input in one message", async () => {
		const { deps, startCapture, requestDevice, broadcastError } = setup([
			windowInput,
			deviceInput,
		]);
		startCapture.mockRejectedValue(new Error("Window not found"));
		requestDevice.mockResolvedValue({ error: "Device is no longer available" });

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
