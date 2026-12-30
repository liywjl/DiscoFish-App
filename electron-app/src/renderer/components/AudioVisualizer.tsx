import { useEffect, useRef } from "react";
import { useAnimationFrame } from "../hooks/useAnimationFrame";

const BAR_COUNT = 6;
const BAR_MAX_HEIGHT_PX = 16;
const BAR_MIN_HEIGHT_PX = 4;
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => index);
const IDLE_LEVELS: number[] = Array(BAR_COUNT).fill(0);

interface AudioVisualizerProps {
	getAnalyser: () => AnalyserNode | null;
	isActive: boolean;
	className?: string;
}

function toBarLevels(data: Uint8Array): number[] {
	const binCount = data.length;
	if (binCount === 0) return IDLE_LEVELS;
	const step = Math.max(1, Math.floor(binCount / BAR_COUNT));
	const levels: number[] = [];
	for (let i = 0; i < BAR_COUNT; i++) {
		const start = i * step;
		const end = Math.min(start + step, binCount);
		let sum = 0;
		for (let j = start; j < end; j++) {
			sum += data[j];
		}
		const normalized = sum / (end - start) / 255;
		levels.push(Math.round(normalized * BAR_MAX_HEIGHT_PX) / BAR_MAX_HEIGHT_PX);
	}
	return levels;
}

function barTransform(level: number) {
	const height = Math.max(BAR_MIN_HEIGHT_PX, level * BAR_MAX_HEIGHT_PX);
	return `translateY(${BAR_MAX_HEIGHT_PX - height}px)`;
}

const IDLE_TRANSFORM = barTransform(0);

function paintBars(
	bars: Array<HTMLSpanElement | null>,
	shownLevels: number[],
	levels: number[],
) {
	for (const index of BARS) {
		const bar = bars[index];
		if (!bar || shownLevels[index] === levels[index]) continue;
		shownLevels[index] = levels[index];
		bar.style.transform = barTransform(levels[index]);
	}
}

export function AudioVisualizer({
	getAnalyser,
	isActive,
	className = "text-emerald-400",
}: AudioVisualizerProps) {
	const bars = useRef<Array<HTMLSpanElement | null>>([]);
	const shownLevels = useRef<number[]>([]);
	const samples = useRef(new Uint8Array(0));

	useAnimationFrame(() => {
		const analyser = getAnalyser();
		if (!analyser) return;
		if (samples.current.length !== analyser.frequencyBinCount)
			samples.current = new Uint8Array(analyser.frequencyBinCount);
		analyser.getByteFrequencyData(samples.current);
		paintBars(bars.current, shownLevels.current, toBarLevels(samples.current));
	}, isActive);

	useEffect(() => {
		if (!isActive) paintBars(bars.current, shownLevels.current, IDLE_LEVELS);
	}, [isActive]);

	return (
		<span className={`flex h-4 items-end gap-0.5 ${className}`}>
			{BARS.map((index) => (
				<span
					key={index}
					className="h-4 w-1 overflow-hidden rounded-full"
					style={{ opacity: isActive ? 1 : 0.3 }}
				>
					<span
						ref={(bar) => {
							bars.current[index] = bar;
						}}
						className="block h-full w-full rounded-full bg-current transition-transform duration-75"
						style={{ transform: IDLE_TRANSFORM }}
					/>
				</span>
			))}
		</span>
	);
}
