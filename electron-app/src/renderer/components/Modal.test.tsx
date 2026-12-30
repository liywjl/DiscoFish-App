import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { Modal } from "./Modal";

function Harness({ onClose }: { onClose: () => void }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			{open && (
				<Modal
					label="Example"
					className="w-40"
					onClose={() => {
						onClose();
						setOpen(false);
					}}
				>
					<button type="button">Inside</button>
				</Modal>
			)}
		</>
	);
}

it("opens as a modal dialog, closes on Escape and returns focus to the opener", () => {
	const onClose = vi.fn();
	render(<Harness onClose={onClose} />);
	const opener = screen.getByRole("button", { name: "Open" });
	opener.focus();
	fireEvent.click(opener);
	const dialog = screen.getByRole("dialog", { name: "Example" });
	expect(dialog).toHaveAttribute("open");
	fireEvent.keyDown(screen.getByRole("button", { name: "Inside" }), {
		key: "Escape",
	});
	expect(onClose).toHaveBeenCalledOnce();
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	expect(opener).toHaveFocus();
});

it("ignores a late close event once the dialog is showing again", () => {
	const onClose = vi.fn();
	render(<Harness onClose={onClose} />);
	fireEvent.click(screen.getByRole("button", { name: "Open" }));
	fireEvent(screen.getByRole("dialog"), new Event("close"));
	expect(onClose).not.toHaveBeenCalled();
	expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("closes on a backdrop click but not on a click inside the panel", () => {
	const onClose = vi.fn();
	render(<Harness onClose={onClose} />);
	fireEvent.click(screen.getByRole("button", { name: "Open" }));
	const dialog = screen.getByRole("dialog");
	vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(
		DOMRect.fromRect({ x: 100, y: 100, width: 200, height: 200 }),
	);
	fireEvent.click(dialog, { clientX: 150, clientY: 150 });
	expect(onClose).not.toHaveBeenCalled();
	fireEvent.click(dialog, { clientX: 20, clientY: 20 });
	expect(onClose).toHaveBeenCalledOnce();
});
