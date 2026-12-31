import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { QrDisplayDialog } from "./QrDisplayDialog";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
vi.mock("qrcode", () => ({
	default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr") },
}));

let hostAddress = "10.78.0.10";

function displayHref() {
	return screen
		.getByRole("link", { name: "Open display" })
		.getAttribute("href");
}

function jsonResponse(body: unknown) {
	return new Response(JSON.stringify(body), { status: 200 });
}

async function openDialogAtOldAddress() {
	render(<QrDisplayDialog initialMode="browser" onClose={() => {}} />);
	await waitFor(() => expect(displayHref()).toContain("10.78.0.10"));
}

async function hostMovesTo(address: string) {
	hostAddress = address;
	await act(() => vi.advanceTimersByTimeAsync(6000));
}

beforeEach(() => {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	hostAddress = "10.78.0.10";
	vi.mocked(hostFetch)
		.mockReset()
		.mockImplementation(async (input) =>
			input === "/api/host/info"
				? jsonResponse({
						ip: hostAddress,
						apiPort: 3456,
						devUiPort: 5173,
						prodUiPort: 3456,
					})
				: jsonResponse({ supported: false, host: { enabled: false } }),
		);
});

afterEach(() => {
	vi.useRealTimers();
});

it("follows the host to a new address while it stays open", async () => {
	await openDialogAtOldAddress();

	await hostMovesTo("10.78.0.11");

	expect(displayHref()).toContain("10.78.0.11");
});

it("keeps the last real address while the host has no network", async () => {
	await openDialogAtOldAddress();

	await hostMovesTo("localhost");

	expect(displayHref()).toContain("10.78.0.10");
});
