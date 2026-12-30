import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PermissionsProvider } from "./PermissionsProvider";
import { RecordingSetupButton } from "./RecordingSetupButton";
import { RecordingSetupModal } from "./RecordingSetupModal";

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.unstubAllGlobals();
});

it("opens missing access in a dismissible modal, restores the page, and closes after recovery", async () => {
	let recording = "missing";
	vi.stubGlobal(
		"fetch",
		vi.fn(
			async () => new Response(JSON.stringify({ supported: true, recording })),
		),
	);
	render(
		<PermissionsProvider>
			<RecordingSetupButton />
			<main>Host content</main>
			<RecordingSetupModal />
		</PermissionsProvider>,
	);
	const dialog = await screen.findByRole("dialog", { name: "Mac setup" });
	expect(dialog).toHaveAttribute("open");
	fireEvent.keyDown(dialog, { key: "Escape" });
	await waitFor(() =>
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
	);
	fireEvent.click(screen.getByRole("button", { name: "Mac setup" }));
	await screen.findByRole("dialog", { name: "Mac setup" });
	recording = "granted";
	fireEvent(window, new Event("focus"));
	await waitFor(() =>
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
	);
	expect(
		screen.queryByRole("button", { name: "Mac setup" }),
	).not.toBeInTheDocument();
});
