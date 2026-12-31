import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "../../shared/updates";
import { ListenerSettingsProvider } from "./ListenerSettingsProvider";
import { UpdateButton } from "./UpdateButton";
import { UpdatesProvider } from "./UpdatesProvider";
import { UserSettingsModal } from "./UserSettingsModal";

const status: UpdateStatus = {
	version: "1.0.0",
	supported: true,
	lastUpdateCheckAt: Date.now(),
	update: {
		latestVersion: "1.1.0",
		downloadUrl: "https://discofishapp.com/download",
		releaseNotes: null,
	},
	error: null,
};

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function setup(result = status) {
	const checkForUpdates = vi.fn().mockResolvedValue(result);
	const openUpdateDownload = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("audioStreamer", { checkForUpdates, openUpdateDownload });
	return { checkForUpdates, openUpdateDownload };
}

describe("quiet update button", () => {
	it("appears after detection and remains available for repeated clicks", async () => {
		const { openUpdateDownload } = setup();
		render(
			<UpdatesProvider>
				<UpdateButton />
			</UpdatesProvider>,
		);
		const button = await screen.findByRole("button", {
			name: "Update available",
		});
		expect(button).toHaveAttribute("title", expect.stringContaining("1.1.0"));
		expect(openUpdateDownload).not.toHaveBeenCalled();
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		fireEvent.click(button);
		await waitFor(() => expect(button).toBeEnabled());
		fireEvent.click(button);
		await waitFor(() => expect(openUpdateDownload).toHaveBeenCalledTimes(2));
		expect(button).toBeVisible();
	});

	it("stays hidden when current or offline", async () => {
		const { checkForUpdates } = setup({
			...status,
			update: null,
			error: "Offline",
		});
		render(
			<UpdatesProvider>
				<UpdateButton />
			</UpdatesProvider>,
		);
		await waitFor(() => expect(checkForUpdates).toHaveBeenCalledOnce());
		expect(screen.queryByRole("button")).not.toBeInTheDocument();
		expect(screen.queryByText("Offline")).not.toBeInTheDocument();
	});

	it("allows retry after a failed download without a modal", async () => {
		const { openUpdateDownload } = setup();
		openUpdateDownload.mockRejectedValueOnce(new Error("browser failed"));
		render(
			<UpdatesProvider>
				<UpdateButton />
			</UpdatesProvider>,
		);
		fireEvent.click(
			await screen.findByRole("button", { name: "Update available" }),
		);
		expect(await screen.findByRole("status")).toHaveTextContent(
			"Click to retry",
		);
		fireEvent.click(screen.getByRole("button", { name: "Update available" }));
		await waitFor(() =>
			expect(screen.queryByRole("status")).not.toBeInTheDocument(),
		);
		expect(openUpdateDownload).toHaveBeenCalledTimes(2);
	});

	it("detects a later release and stops periodic checks on unmount", async () => {
		vi.useFakeTimers();
		const { checkForUpdates } = setup({ ...status, update: null });
		const view = render(
			<UpdatesProvider>
				<UpdateButton />
			</UpdatesProvider>,
		);
		await act(async () => {});
		expect(screen.queryByRole("button")).not.toBeInTheDocument();
		checkForUpdates.mockResolvedValue(status);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
		});
		expect(
			screen.getByRole("button", { name: "Update available" }),
		).toBeVisible();
		view.unmount();
		await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
		expect(checkForUpdates).toHaveBeenCalledTimes(2);
	});

	it("shares a manual settings check with the sidebar", async () => {
		const { checkForUpdates } = setup({ ...status, update: null });
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				json: async () => ({ version: "1.0.0", lastUpdateCheckAt: null }),
			}),
		);
		render(
			<UpdatesProvider>
				<UpdateButton />
				<ListenerSettingsProvider>
					<UserSettingsModal onClose={() => {}} />
				</ListenerSettingsProvider>
			</UpdatesProvider>,
		);
		expect(await screen.findByText("You’re up to date.")).toBeVisible();
		checkForUpdates.mockResolvedValue(status);
		fireEvent.click(screen.getByRole("button", { name: /Check for updates/ }));
		await waitFor(() =>
			expect(
				screen.getAllByRole("button", { name: "Update available" }),
			).toHaveLength(2),
		);
		expect(checkForUpdates).toHaveBeenCalledTimes(2);
	});
});
