import { render, screen, waitFor } from "@testing-library/react";
import QRCode from "qrcode";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GuestHelpModal } from "./GuestHelpModal";

vi.mock("qrcode", () => ({
	default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,qr") },
}));

const code = "y".repeat(52);
const props = {
	onClose: vi.fn(),
	status: "playing" as const,
	isPlaying: true,
	quality: {
		quality: "good" as const,
		bufferUnderruns: 0,
		totalPacketsReceived: 1,
		averageLatencyMs: 0,
		maxLatencyMs: 0,
	},
};

afterEach(() => {
	window.history.replaceState(null, "", "/");
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("GuestHelpModal party sharing", () => {
	it("offers only the session's P2P QR in the mobile app", async () => {
		window.history.replaceState(null, "", `/#pairingCode=${code}`);
		render(<GuestHelpModal {...props} />);
		expect(
			screen.queryByText(`discofish://pair?code=${code}`),
		).not.toBeInTheDocument();
		await waitFor(() =>
			expect(QRCode.toDataURL).toHaveBeenCalledWith(
				`discofish://pair?code=${code}`,
				expect.any(Object),
			),
		);
		expect(screen.queryByTestId("share-link-button")).not.toBeInTheDocument();
		expect(screen.getByAltText("QR code to share this stream")).toBeVisible();
	});

	it("does not offer localhost as a share link in older app builds", () => {
		render(<GuestHelpModal {...props} />);
		expect(screen.queryByTestId("share-link-button")).not.toBeInTheDocument();
		expect(QRCode.toDataURL).not.toHaveBeenCalled();
		expect(screen.getByText(/update DiscoFish to share/)).toBeVisible();
	});
});
