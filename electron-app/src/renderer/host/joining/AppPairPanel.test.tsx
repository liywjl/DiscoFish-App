import { extractPairingCode } from "@discofish/protocol";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { AppPairPanel } from "./AppPairPanel";
import { useP2PHost } from "./useP2PHost";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
const qrDataUrl = vi.hoisted(() =>
	vi.fn((value: string) => (value ? "data:image/png;base64,test" : "")),
);
vi.mock("../../ui/useQrDataUrl", () => ({
	useQrDataUrl: qrDataUrl,
}));

function status(enabled: boolean) {
	return Response.json({
		supported: true,
		host: { enabled, pairingCode: enabled ? "test-code" : null },
	});
}

function PairingTab({ active }: { active: boolean }) {
	const pairing = useP2PHost(active);
	return <AppPairPanel pairing={pairing} />;
}

const requests = vi.mocked(hostFetch);
const enableRequests = () =>
	requests.mock.calls.filter(
		([, init]) => init?.body === JSON.stringify({ enabled: true }),
	);

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
	requests.mockReset();
	qrDataUrl.mockClear();
	requests.mockImplementation(async (_url, init) => {
		return status(init?.body === JSON.stringify({ enabled: true }));
	});
});

describe("app tab pairing", () => {
	it("waits until selected, then creates the QR code automatically", async () => {
		const { rerender } = render(<PairingTab active={false} />);
		await waitFor(() =>
			expect(screen.getByTestId("listen-enable-p2p")).toBeEnabled(),
		);
		expect(enableRequests()).toHaveLength(0);
		rerender(<PairingTab active />);
		await screen.findByAltText("QR code to join with DiscoFish or get the app");
		expect(enableRequests()).toHaveLength(1);
	});

	it("reuses an existing pairing code", async () => {
		requests.mockResolvedValue(status(true));
		render(<PairingTab active />);
		await screen.findByAltText("QR code to join with DiscoFish or get the app");
		expect(enableRequests()).toHaveLength(0);
	});

	it("uses one link for installation, pairing, and copying", async () => {
		const code = "y".repeat(52);
		const link = `https://discofishapp.com/app#code=${code}`;
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		requests.mockResolvedValue(
			Response.json({
				supported: true,
				host: { enabled: true, pairingCode: code, connectedPeers: 0 },
			}),
		);
		render(<PairingTab active />);
		await screen.findByAltText("QR code to join with DiscoFish or get the app");
		expect(qrDataUrl).toHaveBeenLastCalledWith(link);
		expect(extractPairingCode(link)).toBe(code);
		expect(screen.getAllByRole("img")).toHaveLength(1);
		expect(
			screen.queryByRole("button", { name: "Get the app" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Pair in DiscoFish" }),
		).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Copy pairing link" }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
	});

	it("respects Turn off until the app tab is selected again", async () => {
		const { rerender } = render(<PairingTab active />);
		fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
		await screen.findByTestId("listen-enable-p2p");
		expect(enableRequests()).toHaveLength(1);
		rerender(<PairingTab active={false} />);
		rerender(<PairingTab active />);
		await screen.findByRole("button", { name: "Turn off" });
		expect(enableRequests()).toHaveLength(2);
	});

	it("allows retry after an activation failure without retrying in a loop", async () => {
		requests.mockResolvedValueOnce(status(false));
		requests.mockRejectedValueOnce(new Error("Connection unavailable"));
		render(<PairingTab active />);
		await screen.findByText("Connection unavailable");
		expect(enableRequests()).toHaveLength(1);
		fireEvent.click(screen.getByTestId("listen-enable-p2p"));
		await screen.findByRole("button", { name: "Turn off" });
		expect(enableRequests()).toHaveLength(2);
	});

	it("does not activate unsupported hosts", async () => {
		requests.mockResolvedValue(Response.json({ supported: false }));
		render(<PairingTab active />);
		await screen.findByText("P2P streaming is not supported on this machine.");
		expect(enableRequests()).toHaveLength(0);
	});
});
