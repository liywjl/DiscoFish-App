import { useRef } from "react";
import { useAnimationFrame } from "../hooks/useAnimationFrame";

export interface LiveFrequencyVisualizerProps {
	readBands: () => number[];
	width?: number;
	height?: number;
	barColor?: string;
	className?: string;
}

const DEFAULT_BAR_COLOUR = "#00e3fd";
const BAR_COUNT = 6;
const BAR_GAP = 1.5;
const MIN_BAR_H = 2;
const MAX_BAND = 255;
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => index);

function barHeight(band: number, height: number) {
	return Math.max(MIN_BAR_H, Math.min(1, band / MAX_BAND) * height);
}

export function LiveFrequencyVisualizer({
	readBands,
	width = 64,
	height = 32,
	barColor = DEFAULT_BAR_COLOUR,
	className = "",
}: LiveFrequencyVisualizerProps) {
	const bars = useRef<Array<SVGRectElement | null>>([]);
	const shownBands = useRef<number[]>([]);
	const barWidth = (width - (BAR_COUNT - 1) * BAR_GAP) / BAR_COUNT;
	const restingHeight = barHeight(0, height);

	useAnimationFrame(() => {
		const bands = readBands();
		for (const index of BARS) {
			const band = bands[index] || 0;
			const bar = bars.current[index];
			if (!bar || shownBands.current[index] === band) continue;
			shownBands.current[index] = band;
			const next = barHeight(band, height);
			bar.setAttribute("y", String(height - next));
			bar.setAttribute("height", String(next));
		}
	});

	return (
		<svg
			aria-hidden="true"
			width={width}
			height={height}
			className={`isolate transform-gpu ${className}`}
			style={{ willChange: "contents" }}
			viewBox={`0 0 ${width} ${height}`}
			preserveAspectRatio="none"
		>
			{BARS.map((index) => (
				<rect
					key={index}
					ref={(bar) => {
						bars.current[index] = bar;
					}}
					x={index * (barWidth + BAR_GAP)}
					y={height - restingHeight}
					width={barWidth}
					height={restingHeight}
					fill={barColor}
					rx={barWidth / 2}
					ry={barWidth / 2}
				/>
			))}
		</svg>
	);
}
