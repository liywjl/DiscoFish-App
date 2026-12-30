import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveFrequencyVisualizer } from "./FrequencyVisualizer";

let frames: FrameRequestCallback[] = [];

function runFrame() {
	const pending = frames;
	frames = [];
	act(() => {
		for (const frame of pending) frame(0);
	});
}

function barHeights(container: HTMLElement) {
	return Array.from(container.querySelectorAll("rect"), (bar) =>
		Number(bar.getAttribute("height")),
	);
}

beforeEach(() => {
	frames = [];
	vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
		frames.push(frame);
		return frames.length;
	});
	vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
	vi.unstubAllGlobals();
});

it("draws the latest bands on each animation frame without re-rendering", () => {
	let bands = [0, 0, 0, 0, 0, 0];
	let renders = 0;
	function Meter() {
		renders++;
		return (
			<LiveFrequencyVisualizer readBands={() => bands} width={64} height={32} />
		);
	}
	const { container } = render(<Meter />);
	expect(barHeights(container)).toEqual(Array(6).fill(2));

	bands = [255, 127.5, 0, 0, 0, 0];
	runFrame();
	expect(barHeights(container)).toEqual([32, 16, 2, 2, 2, 2]);
	expect(container.querySelector("rect")?.getAttribute("y")).toBe("0");

	bands = [0, 0, 0, 0, 0, 0];
	runFrame();
	expect(barHeights(container)).toEqual(Array(6).fill(2));
	expect(renders).toBe(1);
});
