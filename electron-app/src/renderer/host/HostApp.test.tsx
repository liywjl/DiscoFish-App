import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { hostFetch } from "../server-api/host-api";
import { basePerfPayload } from "../testing/perf-payload";
import HostApp from "./HostApp";
import { useHealthStatus } from "./layout/useHealthStatus";

vi.mock("../server-api/host-api", () => ({ hostFetch: vi.fn() }));
vi.mock("./settings/UpdatesProvider", () => ({
	UpdatesProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./recording-setup/PermissionsProvider", () => ({
	PermissionsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./channels/channels-context", () => ({
	ChannelsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./joining/HostInfoProvider", () => ({
	HostInfoProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./inputs/WindowsAudioCapture", () => ({
	WindowsAudioCapture: () => null,
}));
vi.mock("./recording-setup/RecordingSetupModal", () => ({
	RecordingSetupModal: () => null,
}));
vi.mock("./SimplePage", () => ({
	default: () => <Link to="/host/advanced">Advanced</Link>,
}));
vi.mock("./AdvancedPage", () => ({
	default: function Advanced() {
		const health = useHealthStatus();
		return (
			<>
				<span>{health.label}</span>
				<Link to="/host">Simple</Link>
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
	window.history.pushState(null, "", "/host");
	const page = render(<HostApp />);
	await act(() => vi.advanceTimersByTimeAsync(0));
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
	page.unmount();
	await act(() => vi.advanceTimersByTimeAsync(10000));
	expect(hostFetch).toHaveBeenCalledTimes(3);
});
