import { parseQrDisplayHash } from "@discofish/protocol";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { Sidebar } from "../layout/Sidebar";
import { HostInfoProvider } from "./HostInfoProvider";
import { JoinTabs } from "./JoinTabs";
import { QrDisplayDialog } from "./QrDisplayDialog";
import { useP2PHost } from "./useP2PHost";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
vi.mock("./IrohPanel", () => ({ IrohPanel: () => null }));
vi.mock("../settings/UpdateButton", () => ({ UpdateButton: () => null }));
vi.mock("qrcode", () => ({
	default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr") },
}));

const code = "y".repeat(52);
let enabled = true;
const writeText = vi.fn<(value: string) => Promise<void>>();

function displayHref() {
	const href = screen
		.getByRole("link", { name: "Open display" })
		.getAttribute("href");
	if (!href) throw new Error("Open display link has no href");
	return href;
}

beforeEach(() => {
	enabled = true;
	writeText.mockReset().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText },
	});
	vi.mocked(hostFetch)
		.mockReset()
		.mockImplementation(async (input, init) => {
			if (input === "/api/host/info")
				return new Response(
					JSON.stringify({
						ip: "192.168.1.42",
						devUiPort: 5173,
						prodUiPort: 3456,
					}),
				);
			if (init?.method === "POST") enabled = true;
			return new Response(
				JSON.stringify({
					supported: true,
					host: { enabled, pairingCode: enabled ? code : null },
				}),
			);
		});
});
afterEach(() => {
	vi.restoreAllMocks();
});

function Dialog({ onClose }: { onClose: () => void }) {
	const pairing = useP2PHost(false);
	return (
		<QrDisplayDialog
			initialMode="browser"
			pairing={pairing}
			onClose={onClose}
		/>
	);
}

function renderDialog(onClose: () => void = () => {}) {
	return render(
		<HostInfoProvider>
			<Dialog onClose={onClose} />
		</HostInfoProvider>,
	);
}

describe("QR display sharing", () => {
	it("keeps the Simple connection controls unchanged and opts in through the Advanced sidebar", async () => {
		const view = render(<JoinTabs />);
		await screen.findByRole("button", { name: "Copy listener link" });
		expect(
			screen.queryByRole("button", { name: /QR display/ }),
		).not.toBeInTheDocument();
		view.unmount();
		render(<Sidebar />);
		const trigger = await screen.findByRole("button", { name: /QR display/ });
		fireEvent.click(trigger);
		expect(
			await screen.findByRole("dialog", { name: "Share QR display" }),
		).toBeVisible();
	});

	it("copies only the selected joining methods and exposes the same URL for opening", async () => {
		renderDialog();
		const copy = screen.getByRole("button", { name: "Copy display link" });
		await waitFor(() => expect(copy).toBeEnabled());
		fireEvent.click(copy);
		await waitFor(() => expect(writeText).toHaveBeenCalled());
		const browserOnly = new URL(writeText.mock.calls[0][0]);
		expect(parseQrDisplayHash(browserOnly.hash)?.pairingCode).toBeUndefined();
		expect(parseQrDisplayHash(browserOnly.hash)?.browserUrl).toMatch(
			/^http:\/\/192\.168\.1\.42:/,
		);
		fireEvent.click(screen.getByRole("button", { name: "Both" }));
		const both = displayHref();
		expect(parseQrDisplayHash(new URL(both).hash)?.pairingCode).toBe(code);
		fireEvent.click(copy);
		await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(both));
		fireEvent.click(screen.getByRole("button", { name: "App" }));
		const appOnly = displayHref();
		expect(parseQrDisplayHash(new URL(appOnly).hash)).toEqual({
			pairingCode: code,
		});
	});

	it("requires explicit activation before sharing an app QR when pairing is off", async () => {
		enabled = false;
		renderDialog();
		await waitFor(() =>
			expect(screen.getByRole("button", { name: "Both" })).toBeEnabled(),
		);
		fireEvent.click(screen.getByRole("button", { name: "Both" }));
		expect(
			screen.getByRole("button", { name: "Copy display link" }),
		).toBeDisabled();
		expect(
			vi
				.mocked(hostFetch)
				.mock.calls.some(([, init]) => init?.method === "POST"),
		).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "Enable app pairing" }));
		await waitFor(() =>
			expect(
				screen.getByRole("button", { name: "Copy display link" }),
			).toBeEnabled(),
		);
		expect(hostFetch).toHaveBeenCalledWith(
			"/api/host/p2p",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({ enabled: true }),
			}),
		);
	});

	it("keeps unsupported app sharing disabled and lets clipboard failures fall back to the URL", async () => {
		vi.mocked(hostFetch).mockImplementation(
			async (input) =>
				new Response(
					JSON.stringify(
						input === "/api/host/info"
							? { ip: "192.168.1.42", devUiPort: 5173, prodUiPort: 3456 }
							: { supported: false },
					),
				),
		);
		writeText.mockRejectedValueOnce(new Error("denied"));
		renderDialog();
		await waitFor(() =>
			expect(
				screen.getByRole("button", { name: "Copy display link" }),
			).toBeEnabled(),
		);
		expect(screen.getByRole("button", { name: "App" })).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "Copy display link" }));
		await screen.findByText(/Couldn’t copy automatically/);
		expect(
			screen.getByRole("textbox", { name: "QR display link" }),
		).toHaveFocus();
	});

	it("recovers from a failed load and restores focus when dismissed", async () => {
		vi.mocked(hostFetch).mockRejectedValueOnce(new Error("Host unavailable"));
		const trigger = document.createElement("button");
		document.body.append(trigger);
		trigger.focus();
		const close = vi.fn();
		const view = renderDialog(close);
		await screen.findByRole("alert");
		expect(
			screen.getByRole("button", { name: "Copy display link" }),
		).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		await waitFor(() =>
			expect(
				screen.getByRole("button", { name: "Copy display link" }),
			).toBeEnabled(),
		);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(close).toHaveBeenCalled();
		view.unmount();
		expect(trigger).toHaveFocus();
		trigger.remove();
	});
});
