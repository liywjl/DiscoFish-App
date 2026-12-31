import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getHostBridge, hostFetch } from "../../server-api/host-api";
import { MicrophoneSelection } from "./MicrophoneSelection";

vi.mock("../../server-api/host-api", () => ({
	hostFetch: vi.fn(),
	getHostBridge: vi.fn(),
}));
const device = { id: 7, uid: "usb", name: "USB Mic", channelCount: 1 };
const selected = {
	name: device.name,
	pid: 0,
	sourceId: "microphone:usb:1",
	streamId: "microphone_7_1",
	source: { kind: "microphone" as const, deviceUID: "usb", channel: 1 },
};

beforeEach(() => {
	vi.mocked(hostFetch).mockReset();
	vi.mocked(hostFetch).mockResolvedValue(
		Response.json({
			devices: [device],
			permission: "not-determined",
			activeStreamIds: [],
		}),
	);
	vi.mocked(getHostBridge).mockReset();
});

describe("microphone selection", () => {
	it("discovers passively and starts only on selection, keeping consent pending", async () => {
		let finish!: () => void;
		const add = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				}),
		);
		render(
			<MicrophoneSelection
				selectedInputs={[]}
				onAdd={add}
				onRemove={vi.fn()}
			/>,
		);
		const tile = await screen.findByRole("button", {
			name: "USB Mic",
		});
		expect(add).not.toHaveBeenCalled();
		expect(hostFetch).toHaveBeenCalledWith(
			"/api/host/microphones",
			expect.anything(),
		);
		fireEvent.click(tile);
		expect(add).toHaveBeenCalledWith(device, 1);
		expect(tile).toBeDisabled();
		expect(tile).toHaveAttribute("aria-pressed", "false");
		await act(async () => finish());
		await waitFor(() => expect(tile).not.toBeDisabled());
	});

	it("keeps denied capture unselected and opens microphone Settings", async () => {
		const openSettings = vi.fn().mockResolvedValue(undefined);
		vi.mocked(getHostBridge).mockReturnValue({ version: 1, openSettings });
		const add = vi.fn(async () => {
			vi.mocked(hostFetch).mockResolvedValue(
				Response.json({
					devices: [device],
					permission: "denied",
					activeStreamIds: [],
				}),
			);
			throw new Error("Allow microphone access.");
		});
		render(
			<MicrophoneSelection
				selectedInputs={[]}
				onAdd={add}
				onRemove={vi.fn()}
			/>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "USB Mic" }));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Allow microphone access.",
		);
		expect(screen.getByRole("button", { name: "USB Mic" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		fireEvent.click(
			await screen.findByRole("button", { name: "Open System Settings" }),
		);
		expect(openSettings).toHaveBeenCalledWith("microphone");
	});

	it("lists individual interface channels and retains disconnected selections for removal", async () => {
		vi.mocked(hostFetch).mockResolvedValue(
			Response.json({
				devices: [
					{ id: 8, uid: "interface", name: "Interface", channelCount: 2 },
				],
				permission: "granted",
				activeStreamIds: [],
			}),
		);
		const remove = vi.fn();
		const add = vi.fn().mockResolvedValue(undefined);
		render(
			<MicrophoneSelection
				selectedInputs={[selected]}
				onAdd={add}
				onRemove={remove}
			/>,
		);
		fireEvent.click(
			await screen.findByRole("button", {
				name: "Interface · Input 2",
			}),
		);
		await waitFor(() =>
			expect(add).toHaveBeenCalledWith(
				expect.objectContaining({ uid: "interface" }),
				2,
			),
		);
		const disconnected = screen.getByRole("button", {
			name: "USB Mic",
		});
		expect(disconnected).toHaveTextContent("Disconnected");
		await waitFor(() => expect(disconnected).not.toBeDisabled());
		fireEvent.click(disconnected);
		expect(remove).toHaveBeenCalledWith(selected.sourceId);
	});
});
