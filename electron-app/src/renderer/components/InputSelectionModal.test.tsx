import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
	PermissionsContext,
	type PermissionsState,
} from "../lib/permissions-context";
import { InputSelectionModal } from "./InputSelectionModal";

const noop = () => {};

describe("InputSelectionModal", () => {
	it("shows loading state when isLoading, regardless of availableInputs", () => {
		render(
			<InputSelectionModal
				onClose={noop}
				availableInputs={[]}
				selectedInputs={[]}
				onAddInput={noop}
				onRemoveInput={noop}
				isLoading={true}
			/>,
		);
		expect(screen.getByTestId("loading-inputs")).toBeInTheDocument();
		// must NOT show the empty-state message while loading — regression guard
		expect(screen.queryByTestId("no-inputs-detected")).toBeNull();
	});

	it("shows 'no inputs detected' when not loading and list is empty", () => {
		render(
			<InputSelectionModal
				onClose={noop}
				availableInputs={[]}
				selectedInputs={[]}
				onAddInput={noop}
				onRemoveInput={noop}
				isLoading={false}
			/>,
		);
		expect(screen.getByTestId("no-inputs-detected")).toBeInTheDocument();
		expect(screen.queryByTestId("loading-inputs")).toBeNull();
	});

	it("renders input options when list is non-empty", () => {
		render(
			<InputSelectionModal
				onClose={noop}
				availableInputs={[
					{ id: "window_1", name: "Spotify - Song" },
					{ id: "window_2", name: "Chrome - YouTube" },
				]}
				selectedInputs={[]}
				onAddInput={noop}
				onRemoveInput={noop}
			/>,
		);
		expect(screen.getByText("Spotify - Song")).toBeInTheDocument();
		expect(screen.getByText("Chrome - YouTube")).toBeInTheDocument();
	});

	it("calls onAddInput when an unselected option is clicked", () => {
		const onAddInput = vi.fn();
		render(
			<InputSelectionModal
				onClose={noop}
				availableInputs={[{ id: "window_1", name: "Spotify" }]}
				selectedInputs={[]}
				onAddInput={onAddInput}
				onRemoveInput={noop}
			/>,
		);
		screen.getByTestId("input-option").click();
		expect(onAddInput).toHaveBeenCalledWith("window_1");
	});

	it("calls onRemoveInput when a selected option is clicked", () => {
		const onRemoveInput = vi.fn();
		render(
			<InputSelectionModal
				onClose={noop}
				availableInputs={[{ id: "window_1", name: "Spotify" }]}
				selectedInputs={["window_1"]}
				onAddInput={noop}
				onRemoveInput={onRemoveInput}
			/>,
		);
		screen.getByTestId("input-option").click();
		expect(onRemoveInput).toHaveBeenCalledWith("window_1");
	});
});

it("only marks the selected identity when labels match", () => {
	const add = vi.fn();
	const remove = vi.fn();
	render(
		<InputSelectionModal
			onClose={noop}
			availableInputs={[
				{ id: "window_1", name: "AU Lab - Untitled" },
				{ id: "window_2", name: "AU Lab - Untitled" },
			]}
			selectedInputs={["window_1"]}
			onAddInput={add}
			onRemoveInput={remove}
		/>,
	);
	const buttons = screen.getAllByTestId("input-option");
	expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
	expect(buttons[1]).toHaveAttribute("aria-pressed", "false");
	buttons[1].click();
	expect(add).toHaveBeenCalledWith("window_2");
	buttons[0].click();
	expect(remove).toHaveBeenCalledWith("window_1");
});

it("opens recording setup instead of an empty picker when capture is blocked", () => {
	const showSetup = vi.fn();
	const onClose = vi.fn();
	const permissions = {
		blocked: true,
		showSetup,
		status: { supported: true, recording: "missing" },
	} as unknown as PermissionsState;
	render(
		<PermissionsContext.Provider value={permissions}>
			<InputSelectionModal
				onClose={onClose}
				availableInputs={[]}
				selectedInputs={[]}
				onAddInput={noop}
				onRemoveInput={noop}
			/>
		</PermissionsContext.Provider>,
	);
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	expect(showSetup).toHaveBeenCalledOnce();
	expect(onClose).toHaveBeenCalledOnce();
});
