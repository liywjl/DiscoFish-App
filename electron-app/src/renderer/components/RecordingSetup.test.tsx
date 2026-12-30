import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	PermissionsContext,
	type PermissionsState,
} from "../lib/permissions-context";
import { RECORDING_REQUESTED_KEY } from "../lib/recording-requested-storage";
import { PermissionsProvider } from "./PermissionsProvider";
import { RecordingSetup } from "./RecordingSetup";

const reply = (recording = "missing") =>
	new Response(JSON.stringify({ supported: true, recording }));
const renderSetup = () =>
	render(
		<PermissionsProvider>
			<RecordingSetup />
		</PermissionsProvider>,
	);
afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.unstubAllGlobals();
});

describe("recording onboarding", () => {
	it("keeps the same action while requesting, then offers Settings without a manual check", async () => {
		let finishRequest!: (response: Response) => void;
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(reply())
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => {
						finishRequest = resolve;
					}),
			);
		const openSettings = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("fetch", fetch);
		vi.stubGlobal("audioStreamer", { openSettings });
		renderSetup();
		const button = await screen.findByRole("button", {
			name: "Request access",
		});
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Permission needed")).toBeInTheDocument();
		fireEvent.click(button);
		await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
		expect(button).toHaveTextContent("Request access");
		expect(button).toHaveAttribute("aria-disabled", "true");
		fireEvent.click(button);
		expect(fetch).toHaveBeenCalledTimes(2);
		await act(async () => {
			finishRequest(reply());
		});
		expect(
			await screen.findByRole("button", { name: "Open System Settings" }),
		).toBe(button);
		expect(
			screen.queryByRole("button", { name: "Check again" }),
		).not.toBeInTheDocument();
		fireEvent.click(button);
		await waitFor(() => expect(openSettings).toHaveBeenCalledWith("recording"));
		expect(localStorage.getItem(RECORDING_REQUESTED_KEY)).toBe("true");
	});

	it("does not lose a user request while a background check is running", async () => {
		let finishCheck!: (response: Response) => void;
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(reply())
			.mockImplementationOnce(
				() =>
					new Promise<Response>((resolve) => {
						finishCheck = resolve;
					}),
			)
			.mockResolvedValue(reply());
		vi.stubGlobal("fetch", fetch);
		renderSetup();
		const button = await screen.findByRole("button", {
			name: "Request access",
		});
		fireEvent(window, new Event("focus"));
		await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
		fireEvent.click(button);
		expect(fetch).toHaveBeenCalledTimes(2);
		await act(async () => {
			finishCheck(reply());
		});
		await screen.findByRole("button", { name: "Open System Settings" });
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(fetch.mock.calls[2][0]).toBe("/api/host/permissions/request");
	});

	it("remembers an earlier request and checks automatically on return", async () => {
		localStorage.setItem(RECORDING_REQUESTED_KEY, "true");
		let recording = "missing";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => reply(recording)),
		);
		renderSetup();
		await screen.findByRole("button", { name: "Open System Settings" });
		expect(
			screen.queryByRole("button", { name: "Request access" }),
		).not.toBeInTheDocument();
		recording = "granted";
		fireEvent(window, new Event("focus"));
		await waitFor(() =>
			expect(screen.queryByTestId("recording-setup")).not.toBeInTheDocument(),
		);
		recording = "missing";
		fireEvent(window, new Event("focus"));
		await screen.findByRole("button", { name: "Open System Settings" });
	});

	it("offers restart when the helper cannot check access", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockRejectedValue(new Error("Audio helper unavailable")),
		);
		renderSetup();
		await screen.findByRole("alert");
		expect(
			screen.getByRole("button", { name: "Restart DiscoFish" }),
		).toBeInTheDocument();
		expect(
			screen.queryByText("Checking recording access…"),
		).not.toBeInTheDocument();
	});

	it("does not show macOS onboarding on another platform", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						JSON.stringify({ supported: false, recording: "not-required" }),
					),
			),
		);
		renderSetup();
		await waitFor(() =>
			expect(screen.queryByTestId("recording-setup")).not.toBeInTheDocument(),
		);
	});
});

function permissionsState(
	overrides: Partial<PermissionsState> = {},
): PermissionsState {
	return {
		status: { supported: true, recording: "missing" },
		checking: false,
		busy: false,
		requested: false,
		settingsOpened: false,
		blocked: true,
		issue: null,
		development: false,
		settingsTitle: "Screen & System Audio Recording",
		refreshKey: 0,
		setupOpen: false,
		showSetup: vi.fn(),
		closeSetup: vi.fn(),
		refresh: vi.fn().mockResolvedValue(undefined),
		request: vi.fn().mockResolvedValue(undefined),
		openSettings: vi.fn().mockResolvedValue(undefined),
		restart: vi.fn().mockResolvedValue(undefined),
		reportError: vi.fn(),
		...overrides,
	};
}

const renderWith = (state: PermissionsState) =>
	render(
		<PermissionsContext.Provider value={state}>
			<RecordingSetup />
		</PermissionsContext.Provider>,
	);

describe("recording setup presentation", () => {
	it("renders nothing when access is neither blocked nor failing", () => {
		renderWith(permissionsState({ blocked: false }));
		expect(screen.queryByTestId("recording-setup")).not.toBeInTheDocument();
	});

	it("shows only the checking status while access is being checked", () => {
		renderWith(permissionsState({ checking: true }));
		expect(screen.getByText("Checking recording access…")).toBeInTheDocument();
		expect(
			screen.queryByTestId("recording-primary-action"),
		).not.toBeInTheDocument();
	});

	it("asks to enable app audio with the recovery details for missing access", () => {
		renderWith(permissionsState({ development: true }));
		expect(
			screen.getByRole("heading", { name: "Enable app audio" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("Opens the macOS permission prompt."),
		).toBeInTheDocument();
		expect(screen.getByText("Already enabled?")).toBeInTheDocument();
		expect(
			screen.getByText("Development build: look for Electron or AudioCapture."),
		).toBeInTheDocument();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("offers a retry for a capture failure after access was granted", () => {
		renderWith(
			permissionsState({
				blocked: false,
				status: { supported: true, recording: "granted", error: "stale" },
				issue: "No audio sources loaded",
			}),
		);
		expect(
			screen.getByRole("heading", { name: "Let’s fix audio setup" }),
		).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(
			"No audio sources loaded",
		);
		expect(screen.getByText("Capture needs attention")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Retry audio setup" }),
		).toBeInTheDocument();
		expect(screen.getByText("Already enabled?")).toBeInTheDocument();
	});

	it("hides the already-enabled details when access cannot be checked", () => {
		renderWith(
			permissionsState({
				status: {
					supported: true,
					recording: "unavailable",
					error: "Helper offline",
				},
			}),
		);
		expect(
			screen.getByRole("heading", { name: "Let’s fix audio setup" }),
		).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent("Helper offline");
		expect(screen.queryByText("Already enabled?")).not.toBeInTheDocument();
	});

	it.each([
		[{}, "Respond to the macOS prompt."],
		[{ requested: true }, "Checking audio setup…"],
		[{ settingsOpened: true }, "Checking audio setup…"],
	])("shows a waiting hint once a busy action takes a while (%o)", (overrides, waitingHint) => {
		vi.useFakeTimers();
		try {
			const state = permissionsState({ ...overrides, busy: true });
			const { container } = renderWith(state);
			const actionHint = container.querySelector("#recording-action-hint");
			expect(actionHint).not.toHaveTextContent(waitingHint);
			act(() => {
				vi.advanceTimersByTime(500);
			});
			expect(actionHint).toHaveTextContent(waitingHint);
			fireEvent.click(screen.getByTestId("recording-primary-action"));
			expect(state.request).not.toHaveBeenCalled();
			expect(state.openSettings).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
