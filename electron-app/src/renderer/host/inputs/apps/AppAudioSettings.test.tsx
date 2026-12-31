import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getHostBridge } from "../../../server-api/host-api";
import { AppAudioSettings } from "./AppAudioSettings";

vi.mock("../../../server-api/host-api", () => ({
	getHostBridge: vi.fn(),
	hostFetch: (...args: unknown[]) =>
		fetch(...(args as Parameters<typeof fetch>)),
}));
afterEach(() => vi.unstubAllGlobals());
const app = { id: "app_42", name: "An application" };
const input = { streamId: "app_42", name: "An application", pid: 42 };
const device = {
	id: 12,
	uid: "test-device",
	name: "Audio interface",
	channelCount: 6,
};

it("requires an explicit device and offers only its reported pairs", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ devices: [device] }),
		}),
	);
	const apply = vi.fn().mockResolvedValue(undefined);
	render(<AppAudioSettings app={app} input={input} onSetInputDevice={apply} />);
	fireEvent.click(screen.getByRole("radio", { name: /Specific channel pair/ }));
	const select = await screen.findByLabelText("Audio input device");
	expect(select).toHaveValue("");
	expect(screen.getByTestId("apply-audio-settings")).toBeDisabled();
	fireEvent.change(select, { target: { value: device.uid } });
	expect(screen.queryByRole("button", { name: "7–8" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "3–4" }));
	fireEvent.click(screen.getByTestId("apply-audio-settings"));
	await waitFor(() => expect(apply).toHaveBeenCalledWith(device, 3));
});

it("keeps a missing saved device explicit and allows returning to application audio", async () => {
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValue({ ok: true, json: async () => ({ devices: [] }) }),
	);
	const apply = vi.fn().mockResolvedValue(undefined);
	render(
		<AppAudioSettings
			app={app}
			input={{
				name: "Missing",
				pid: 1,
				streamId: "device_12_3",
				source: { kind: "device", deviceUID: device.uid, firstChannel: 3 },
			}}
			onSetInputDevice={apply}
		/>,
	);
	expect(
		await screen.findByText(/saved device is unavailable/),
	).toBeInTheDocument();
	expect(screen.getByTestId("apply-audio-settings")).toBeDisabled();
	fireEvent.click(screen.getByRole("radio", { name: /Application audio/ }));
	fireEvent.click(screen.getByTestId("apply-audio-settings"));
	await waitFor(() => expect(apply).toHaveBeenCalledWith(null, 3));
});

it("shows capture failures without marking the selection as applied", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ devices: [device] }),
		}),
	);
	const apply = vi
		.fn()
		.mockRejectedValue(new Error("Microphone access denied"));
	render(<AppAudioSettings app={app} input={input} onSetInputDevice={apply} />);
	fireEvent.click(screen.getByRole("radio", { name: /Specific channel pair/ }));
	fireEvent.change(await screen.findByLabelText("Audio input device"), {
		target: { value: device.uid },
	});
	fireEvent.click(screen.getByTestId("apply-audio-settings"));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Microphone access denied",
	);
	expect(screen.getByTestId("apply-audio-settings")).toBeEnabled();
});

it("explains why a mono device has no stereo pair to choose", async () => {
	const mono = { id: 3, uid: "mono", name: "Mono interface", channelCount: 1 };
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ devices: [mono] }),
		}),
	);
	render(
		<AppAudioSettings app={app} input={input} onSetInputDevice={vi.fn()} />,
	);
	fireEvent.click(screen.getByRole("radio", { name: /Specific channel pair/ }));
	fireEvent.change(await screen.findByLabelText("Audio input device"), {
		target: { value: mono.uid },
	});
	expect(screen.getByText(/no stereo pair/)).toBeInTheDocument();
	expect(screen.queryByRole("group", { name: "Stereo pairs" })).toBeNull();
	expect(screen.getByTestId("apply-audio-settings")).toBeDisabled();
});

it("explains Linux capture without offering macOS device routing", async () => {
	vi.mocked(getHostBridge).mockReturnValueOnce({
		version: 1,
		systemInfo: async () => ({
			platform: "linux",
			packaged: true,
			macOSVersion: "",
		}),
	});
	render(
		<AppAudioSettings app={app} input={input} onSetInputDevice={vi.fn()} />,
	);
	await screen.findByText(/PipeWire captures the selected audio stream/);
	expect(
		screen.queryByRole("radio", { name: /Specific channel pair/ }),
	).toBeNull();
});

it("does not offer macOS device routing on Windows, where it can only fail", async () => {
	vi.mocked(getHostBridge).mockReturnValueOnce({
		version: 1,
		systemInfo: async () => ({
			platform: "win32",
			packaged: true,
			macOSVersion: "",
		}),
	});
	render(
		<AppAudioSettings app={app} input={input} onSetInputDevice={vi.fn()} />,
	);

	await waitFor(() =>
		expect(
			screen.queryByRole("radio", { name: /Specific channel pair/ }),
		).toBeNull(),
	);
});
