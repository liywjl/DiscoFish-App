import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { IrohPanel } from "./IrohPanel";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
it("requires explicit enable and keeps mobile pairing separate", async () => {
	const requests = vi.mocked(hostFetch);
	requests.mockImplementation(async (url, init) => {
		expect(url).toBe("/api/host/iroh");
		return Response.json({
			available: true,
			enabled: init?.method === "POST",
			network: "direct",
			connectedPeers: 1,
			directPeers: 1,
			relayedPeers: 0,
			ticket: "test-ticket",
		});
	});
	const { rerender } = render(<IrohPanel active={false} />);
	expect(requests).not.toHaveBeenCalled();
	rerender(<IrohPanel active />);
	const enable = await screen.findByRole("button", {
		name: "Enable Iroh",
		hidden: true,
	});
	expect(requests.mock.calls.every(([, init]) => !init?.method)).toBe(true);
	fireEvent.click(enable);
	await waitFor(() =>
		expect(requests).toHaveBeenCalledWith(
			"/api/host/iroh",
			expect.objectContaining({
				body: JSON.stringify({ enabled: true, network: "direct" }),
			}),
		),
	);
	expect(await screen.findByTestId("copy-iroh-ticket")).toBeInTheDocument();
	expect(screen.getByText(/current app should use/)).toBeInTheDocument();
});
