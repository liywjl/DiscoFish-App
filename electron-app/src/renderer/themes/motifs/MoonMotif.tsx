import { Sparkle } from "../creatures/Sparkle";
import { sequence } from "../sequence";

export function MoonMotif() {
	return (
		<>
			<circle cx="200" cy="85" r="48" fill="currentColor" />
			<circle cx="218" cy="72" r="46" fill="var(--sea)" />
			<g className="slide" stroke="currentColor" strokeWidth="3" opacity=".6">
				{sequence(12).map((i) => (
					<path
						key={i}
						d={`M${184 - i * 9} ${160 + i * 12}q${20 + i * 9} -9 ${40 + i * 15} 0`}
					/>
				))}
			</g>
			<Sparkle x={86} y={75} size={7} />
			<Sparkle x={309} y={110} size={5} />
			<Sparkle x={284} y={33} size={6} />
		</>
	);
}
