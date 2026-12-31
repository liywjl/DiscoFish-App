export function Fish({
	x,
	y,
	scale = 1,
}: {
	x: number;
	y: number;
	scale?: number;
}) {
	return (
		<g transform={`translate(${x} ${y}) scale(${scale})`}>
			<path d="M-48 0 Q0-40 45 0 Q0 40-48 0L-70-22V22Z" fill="currentColor" />
			<circle cx="27" cy="-3" r="3" fill="var(--sea)" />
			<path
				d="M-22-12L-10 12M-9-15L3 15M5-15L17 12"
				stroke="var(--sea)"
				strokeWidth="2"
			/>
		</g>
	);
}
