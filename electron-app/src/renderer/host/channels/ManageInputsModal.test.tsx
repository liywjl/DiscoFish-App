import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ManageInputsModal } from "./ManageInputsModal";

const inputs = [
	{ streamId: "a", name: "Spotify", pid: 1 },
	{ streamId: "b", name: "Chrome", pid: 2 },
	{ streamId: "c", name: "Music", pid: 3 },
];

function renderModal(channelName = "Dance floor") {
	const handlers = {
		onClose: vi.fn(),
		onRenameChannel: vi.fn(),
		onRemoveInput: vi.fn(),
	};
	const view = render(
		<ManageInputsModal
			inputs={inputs}
			channelName={channelName}
			{...handlers}
		/>,
	);
	return { ...view, handlers };
}

it("keeps Update disabled until something changes", () => {
	renderModal();
	const update = screen.getByTestId("update-button");
	expect(update).toBeDisabled();
	fireEvent.change(screen.getByTestId("overflow-channel-name-input"), {
		target: { value: "Dance floor " },
	});
	expect(update).toBeDisabled();
	fireEvent.click(screen.getAllByTestId("overflow-input-option")[0]);
	expect(update).toBeEnabled();
});

it("keeps the draft name when the channel is renamed elsewhere while open", () => {
	const { rerender, handlers } = renderModal();
	const name = screen.getByTestId("overflow-channel-name-input");
	fireEvent.change(name, { target: { value: "My draft" } });
	rerender(
		<ManageInputsModal
			inputs={inputs}
			channelName="Renamed by agent"
			{...handlers}
		/>,
	);
	expect(name).toHaveValue("My draft");
});

it("pluralises pending removals and applies them with the rename", () => {
	const { handlers } = renderModal();
	const options = screen.getAllByTestId("overflow-input-option");
	fireEvent.click(options[0]);
	expect(screen.getByText("(1 pending removal)")).toBeInTheDocument();
	expect(options[0]).toHaveAttribute("aria-pressed", "true");
	fireEvent.click(options[1]);
	expect(screen.getByText("(2 pending removals)")).toBeInTheDocument();
	expect(screen.getByText(/1 input in channel/)).toBeInTheDocument();
	fireEvent.change(screen.getByTestId("overflow-channel-name-input"), {
		target: { value: "  " },
	});
	fireEvent.click(screen.getByTestId("update-button"));
	expect(handlers.onRenameChannel).toHaveBeenCalledWith("Untitled channel");
	expect(handlers.onRemoveInput.mock.calls).toEqual([["a"], ["b"]]);
	expect(handlers.onClose).toHaveBeenCalledOnce();
});
