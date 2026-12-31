import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioVisualizer } from "./AudioVisualizer";

let frames: FrameRequestCallback[] = [];

function runFrame() {
	const pending = frames;
	frames = [];
	act(() => {
		for (const frame of pending) frame(0);
	});
}

function fakeAnalyser(level: number) {
	return {
		frequencyBinCount: 12,
		getByteFrequencyData: vi.fn((data: Uint8Array) => data.fill(level)),
	} as unknown as AnalyserNode;
}

function barHeights(container: HTMLElement) {
	const tracks = container.firstElementChild?.children ?? [];
	return Array.from(tracks, (track) => {
		const bar = track.firstElementChild as HTMLElement;
		const offset = Number(
			/translateY\((\d+)px\)/.exec(bar.style.transform)?.[1],
		);
		return `${16 - offset}px`;
	});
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

describe("AudioVisualizer", () => {
	it("samples the analyser on its own animation frames while active", () => {
		const analyser = fakeAnalyser(255);
		const { container } = render(
			<AudioVisualizer getAnalyser={() => analyser} isActive />,
		);

		runFrame();

		expect(analyser.getByteFrequencyData).toHaveBeenCalledOnce();
		expect(barHeights(container)).toEqual(Array(6).fill("16px"));
	});

	it("does not sample or animate while inactive", () => {
		const analyser = fakeAnalyser(255);
		const { container } = render(
			<AudioVisualizer getAnalyser={() => analyser} isActive={false} />,
		);

		expect(frames).toHaveLength(0);
		expect(analyser.getByteFrequencyData).not.toHaveBeenCalled();
		expect(barHeights(container)).toEqual(Array(6).fill("4px"));
	});

	it("returns to idle bars without re-rendering each frame", () => {
		const analyser = fakeAnalyser(255);
		let renders = 0;
		function Meter({ isActive }: { isActive: boolean }) {
			renders++;
			return (
				<AudioVisualizer getAnalyser={() => analyser} isActive={isActive} />
			);
		}
		const view = render(<Meter isActive />);
		runFrame();
		runFrame();
		expect(renders).toBe(1);
		view.rerender(<Meter isActive={false} />);
		expect(barHeights(view.container)).toEqual(Array(6).fill("4px"));
	});

	it("keeps polling until the analyser exists", () => {
		let analyser: AnalyserNode | null = null;
		const { container } = render(
			<AudioVisualizer getAnalyser={() => analyser} isActive />,
		);

		runFrame();
		analyser = fakeAnalyser(255);
		runFrame();

		expect(barHeights(container)).toEqual(Array(6).fill("16px"));
	});
});
