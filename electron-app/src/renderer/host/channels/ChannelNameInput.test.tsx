import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ChannelNameInput } from "./ChannelNameInput";

it("only renames when the committed name actually changes", () => {
	const onRename = vi.fn();
	render(<ChannelNameInput name="Main room" onRename={onRename} />);
	const input = screen.getByRole("textbox", { name: "Channel name" });
	fireEvent.blur(input);
	fireEvent.change(input, { target: { value: "  Main room  " } });
	fireEvent.blur(input);
	expect(onRename).not.toHaveBeenCalled();
	fireEvent.change(input, { target: { value: "Chill out" } });
	fireEvent.blur(input);
	expect(onRename).toHaveBeenCalledWith("Chill out");
});

it("falls back to a placeholder name when cleared", () => {
	const onRename = vi.fn();
	render(<ChannelNameInput name="Main room" onRename={onRename} />);
	const input = screen.getByRole("textbox", { name: "Channel name" });
	fireEvent.change(input, { target: { value: "" } });
	fireEvent.blur(input);
	expect(onRename).toHaveBeenCalledWith("Untitled channel");
	expect(input).toHaveValue("Untitled channel");
});
