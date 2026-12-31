import { Sparkle } from "../creatures/Sparkle";
import { sequence } from "../sequence";

export function NautilusMotif() {
	return (
		<>
			<g className="rotate">
				<circle cx="200" cy="150" r="110" fill="currentColor" />
				{sequence(20).map((i) => (
					<path
						key={i}
						transform={`rotate(${i * 18} 200 150)`}
						d="M200 150Q207 61 297 99"
						stroke="var(--sea)"
						strokeWidth="3"
						fill="none"
					/>
				))}
				<circle cx="200" cy="150" r="32" fill="var(--pop)" />
				<circle cx="200" cy="150" r="7" fill="var(--sea)" />
			</g>
			<Sparkle x={51} y={66} />
			<Sparkle x={350} y={242} />
		</>
	);
}
