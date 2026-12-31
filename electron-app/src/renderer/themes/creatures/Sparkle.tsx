export function Sparkle({
	x,
	y,
	size = 14,
}: {
	x: number;
	y: number;
	size?: number;
}) {
	return (
		<path
			transform={`translate(${x} ${y}) scale(${size / 14})`}
			d="M0-14Q2-2 14 0Q2 2 0 14Q-2 2-14 0Q-2-2 0-14"
			fill="var(--pop)"
		/>
	);
}
