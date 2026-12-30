import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { hostFetch } from "../lib/host-api";
import { UserSettingsModal } from "./UserSettingsModal";

vi.mock("../lib/host-api", () => ({ hostFetch: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it("loads the host preference and saves changes through the host API", async () => {
	vi.mocked(hostFetch).mockImplementation(async (url, options) => {
		if (url === "/api/host/app-meta") return Response.json({ version: "test" });
		if (options?.method === "POST")
			return Response.json({ animatedThemes: false });
		return Response.json({ animatedThemes: true });
	});
	render(<UserSettingsModal onClose={() => {}} />);
	const toggle = screen.getByRole("switch", {
		name: "Animated listener themes",
	});
	expect(toggle).toBeDisabled();
	await waitFor(() => expect(toggle).toBeChecked());
	fireEvent.click(toggle);
	await waitFor(() => expect(toggle).not.toBeChecked());
	expect(hostFetch).toHaveBeenCalledWith("/api/host/listener-settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ animatedThemes: false }),
	});
});

it("keeps the saved value and reports a failed change", async () => {
	vi.mocked(hostFetch).mockImplementation(async (_url, options) => {
		if (options?.method === "POST") return new Response(null, { status: 500 });
		return Response.json({ animatedThemes: false });
	});
	render(<UserSettingsModal onClose={() => {}} />);
	const toggle = screen.getByRole("switch", {
		name: "Animated listener themes",
	});
	await waitFor(() => expect(toggle).not.toBeDisabled());
	fireEvent.click(toggle);
	expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
	expect(toggle).not.toBeChecked();
});

it("reports a failed app info request instead of showing an empty version", async () => {
	vi.mocked(hostFetch).mockImplementation(async (url) => {
		if (url === "/api/host/app-meta")
			return Response.json({ error: "Host unavailable" }, { status: 503 });
		return Response.json({ animatedThemes: false });
	});
	render(<UserSettingsModal onClose={() => {}} />);
	expect(await screen.findByText("Host unavailable")).toBeInTheDocument();
	expect(
		screen.queryByRole("button", { name: /Request feature/ }),
	).not.toBeInTheDocument();
});
