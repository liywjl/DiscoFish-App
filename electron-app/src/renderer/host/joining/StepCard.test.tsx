import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StepCard } from "./StepCard";

describe("StepCard", () => {
	it("renders step number, title, and children", () => {
		render(
			<StepCard n={2} accent="primary" icon="input" title="Pick input">
				<span>child content</span>
			</StepCard>,
		);
		expect(screen.getByText("Step 2")).toBeInTheDocument();
		expect(screen.getByText("Pick input")).toBeInTheDocument();
		expect(screen.getByText("child content")).toBeInTheDocument();
	});

	it("provides a card button when onClick is provided", () => {
		render(
			<StepCard
				n={1}
				accent="primary"
				icon="input"
				title="t"
				onClick={() => {}}
				data-testid="card"
			>
				x
			</StepCard>,
		);
		expect(screen.getByTestId("card").tagName).toBe("BUTTON");
	});

	it("keeps child controls independent of the card button", () => {
		const open = vi.fn();
		const remove = vi.fn();
		const { container } = render(
			<StepCard
				n={1}
				accent="primary"
				icon="input"
				title="Select input"
				onClick={open}
			>
				<button type="button" onClick={remove}>
					Remove microphone
				</button>
			</StepCard>,
		);
		expect(container.querySelector("button button")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Remove microphone" }));
		expect(remove).toHaveBeenCalledOnce();
		expect(open).not.toHaveBeenCalled();
	});

	it("renders as a <div> when onClick is omitted", () => {
		render(
			<StepCard
				n={1}
				accent="primary"
				icon="input"
				title="t"
				data-testid="card"
			>
				x
			</StepCard>,
		);
		expect(screen.getByTestId("card").tagName).toBe("DIV");
	});

	it("fires onClick when the interactive card is clicked", () => {
		const onClick = vi.fn();
		render(
			<StepCard
				n={1}
				accent="primary"
				icon="input"
				title="t"
				onClick={onClick}
				data-testid="card"
			>
				x
			</StepCard>,
		);
		fireEvent.click(screen.getByTestId("card"));
		expect(onClick).toHaveBeenCalledTimes(1);
	});
});
