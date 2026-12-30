import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePartyMode } from "./usePartyMode";

function Harness() {
	const party = usePartyMode();
	return (
		<div ref={party.containerRef} data-testid="container">
			<button type="button" onClick={party.open}>
				Open
			</button>
			<button type="button" onClick={party.close}>
				Close
			</button>
			<span>{party.isOpen ? "Open display" : "Closed display"}</span>
		</div>
	);
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("party fullscreen", () => {
	it("reopens in viewport mode after native Escape, then permits a later fullscreen session", async () => {
		let now = 0;
		vi.spyOn(performance, "now").mockImplementation(() => now);
		let fullscreen: Element | null = null;
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			get: () => fullscreen,
		});
		const request = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
			configurable: true,
			value: request,
		});
		try {
			render(<Harness />);
			const container = screen.getByTestId("container");
			fireEvent.click(screen.getByText("Open"));
			await act(async () => {
				fullscreen = container;
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			await act(async () => {
				now = 1000;
				fullscreen = null;
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			expect(screen.getByText("Closed display")).toBeInTheDocument();
			now = 1150;
			fireEvent.click(screen.getByText("Open"));
			await act(async () => {
				// The Mac trace re-entered here, then exited again 471 ms later.
				if (request.mock.calls.length > 1) {
					fullscreen = container;
					document.dispatchEvent(new Event("fullscreenchange"));
				}
			});
			await act(async () => {
				now = 1621;
				fullscreen = null;
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			expect(screen.getByText("Open display")).toBeInTheDocument();
			expect(request).toHaveBeenCalledTimes(1);
			fireEvent.keyDown(document, { key: "Escape" });
			expect(screen.getByText("Closed display")).toBeInTheDocument();
			now = 4000;
			fireEvent.click(screen.getByText("Open"));
			await act(async () => {
				fullscreen = container;
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			expect(request).toHaveBeenCalledTimes(2);
			await act(async () => {
				fullscreen = null;
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			expect(screen.getByText("Closed display")).toBeInTheDocument();
		} finally {
			Reflect.deleteProperty(document, "fullscreenElement");
			Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
		}
	});

	it("keeps a reopened display open when the previous fullscreen exit completes", async () => {
		let fullscreen: Element | null = null;
		let finishExit!: () => void;
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			get: () => fullscreen,
		});
		Object.defineProperty(document, "exitFullscreen", {
			configurable: true,
			value: vi.fn(
				() =>
					new Promise<void>((resolve) => {
						finishExit = resolve;
					}),
			),
		});
		const request = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
			configurable: true,
			value: request,
		});
		try {
			render(<Harness />);
			fireEvent.click(screen.getByText("Open"));
			await act(async () => {
				fullscreen = screen.getByTestId("container");
				document.dispatchEvent(new Event("fullscreenchange"));
			});
			fireEvent.click(screen.getByText("Close"));
			fireEvent.click(screen.getByText("Open"));
			await act(async () => {
				fullscreen = null;
				document.dispatchEvent(new Event("fullscreenchange"));
				finishExit();
			});
			expect(screen.getByText("Open display")).toBeInTheDocument();
			expect(request).toHaveBeenCalledTimes(1);
		} finally {
			Reflect.deleteProperty(document, "fullscreenElement");
			Reflect.deleteProperty(document, "exitFullscreen");
			Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
		}
	});

	it("keeps viewport mode when fullscreen is rejected and closes on Escape", async () => {
		const request = vi.fn().mockRejectedValue(new Error("Unavailable"));
		vi.stubGlobal("HTMLElement", HTMLElement);
		Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
			configurable: true,
			value: request,
		});
		try {
			render(<Harness />);
			fireEvent.click(screen.getByText("Open"));
			await waitFor(() => expect(request).toHaveBeenCalled());
			expect(screen.getByText("Open display")).toBeInTheDocument();
			fireEvent.keyDown(document, { key: "Escape" });
			expect(screen.getByText("Closed display")).toBeInTheDocument();
		} finally {
			delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
		}
	});

	it("closes when native fullscreen exits", async () => {
		let fullscreen: Element | null = null;
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			get: () => fullscreen,
		});
		render(<Harness />);
		fireEvent.click(screen.getByText("Open"));
		await act(async () => {
			fullscreen = screen.getByTestId("container");
			document.dispatchEvent(new Event("fullscreenchange"));
			fullscreen = null;
			document.dispatchEvent(new Event("fullscreenchange"));
		});
		expect(screen.getByText("Closed display")).toBeInTheDocument();
		Reflect.deleteProperty(document, "fullscreenElement");
	});
});
