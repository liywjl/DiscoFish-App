import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostFetch } from "../../server-api/host-api";
import { BrowserPanel } from "./BrowserPanel";
import { HostInfoProvider } from "./HostInfoProvider";

vi.mock("../../server-api/host-api", () => ({ hostFetch: vi.fn() }));
vi.mock("qrcode", () => ({
	default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr") },
}));

let hostAddress = "localhost";

function shownLink() {
	return screen.getByTestId("listen-browser-url").textContent;
}

beforeEach(() => {
	hostAddress = "localhost";
	vi.mocked(hostFetch)
		.mockReset()
		.mockImplementation(async () =>
			Response.json({
				ip: hostAddress,
				apiPort: 3456,
				devUiPort: 3456,
				prodUiPort: 3456,
			}),
		);
});

describe("BrowserPanel", () => {
	it("follows the host onto a new network", async () => {
		render(
			<HostInfoProvider>
				<BrowserPanel />
			</HostInfoProvider>,
		);
		await waitFor(() => expect(shownLink()).toBe("http://localhost:3456/"));

		hostAddress = "192.168.1.20";
		await act(async () => {
			window.dispatchEvent(new Event("focus"));
		});

		await waitFor(() => expect(shownLink()).toBe("http://192.168.1.20:3456/"));
	});
});
