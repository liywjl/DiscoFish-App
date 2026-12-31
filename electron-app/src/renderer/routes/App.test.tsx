import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { useHealthStatus } from "../hooks/useHealthStatus";
import { hostFetch } from "../lib/host-api";
import { basePerfPayload } from "../testing/perf-payload";
import App from "./App";

vi.mock("../lib/host-api", () => ({ hostFetch: vi.fn() }));
vi.mock("../components/UpdatesProvider", () => ({
	UpdatesProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../components/PermissionsProvider", () => ({
	PermissionsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../lib/channels-context", () => ({
	ChannelsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../components/WindowsAudioCapture", () => ({
	WindowsAudioCapture: () => null,
}));
vi.mock("../components/RecordingSetupModal", () => ({
	RecordingSetupModal: () => null,
}));
vi.mock("./Listen", () => ({ default: () => <div>Listen</div> }));
vi.mock("./Simple", () => ({
	default: () => <Link to="/host/advanced">Advanced</Link>,
}));
vi.mock("./Main", () => ({
	default: function Advanced() {
		const health = useHealthStatus();
		return (
			<>
				<span>{health.label}</span>
				<Link to="/host">Simple</Link>
				<Link to="/">Listen</Link>
			</>
		);
	},
}));

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.resetAllMocks();
});

it("keeps the host health monitor and its status across Simple/Advanced navigation", async () => {
	vi.useFakeTimers();
	vi.mocked(hostFetch).mockResolvedValue({
		ok: true,
		json: async () => basePerfPayload(),
	} as Response);
	await act(async () => {
		render(
			<MemoryRouter initialEntries={["/host"]}>
				<App />
			</MemoryRouter>,
		);
	});
	expect(hostFetch).toHaveBeenCalledOnce();
	for (let i = 0; i < 3; i++) {
		await act(async () => fireEvent.click(screen.getByText("Advanced")));
		expect(screen.getByText("System OK")).toBeInTheDocument();
		await act(async () => fireEvent.click(screen.getByText("Simple")));
	}
	expect(hostFetch).toHaveBeenCalledOnce();

	// Real overload is still detected while the badge is hidden in Simple.
	const overloaded = basePerfPayload();
	overloaded.cpu.percent = 95;
	vi.mocked(hostFetch).mockResolvedValue({
		ok: true,
		json: async () => overloaded,
	} as Response);
	await act(() => vi.advanceTimersByTimeAsync(10000));
	expect(hostFetch).toHaveBeenCalledTimes(3);
	await act(async () => fireEvent.click(screen.getByText("Advanced")));
	expect(screen.getByText("Computer strained")).toBeInTheDocument();
	expect(hostFetch).toHaveBeenCalledTimes(3);
	await act(async () => fireEvent.click(screen.getByText("Listen")));
	await act(() => vi.advanceTimersByTimeAsync(10000));
	expect(hostFetch).toHaveBeenCalledTimes(3);
});
