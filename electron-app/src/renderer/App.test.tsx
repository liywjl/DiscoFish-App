import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import App from "./App";

vi.mock("./guest/GuestPage", () => ({ default: () => <div>Guest page</div> }));
vi.mock("./host/HostApp", () => ({ default: () => <div>Host app</div> }));

function openPage(path: string) {
	window.history.pushState(null, "", path);
	render(<App />);
}

it("gives a guest the listening page", () => {
	openPage("/");

	expect(screen.getByText("Guest page")).toBeInTheDocument();
});

it("gives the listening page for an address that does not exist", () => {
	openPage("/hosting-tips");

	expect(screen.getByText("Guest page")).toBeInTheDocument();
});

it("opens the host app under /host", async () => {
	openPage("/host/advanced");

	expect(await screen.findByText("Host app")).toBeInTheDocument();
	expect(screen.queryByText("Guest page")).not.toBeInTheDocument();
});
