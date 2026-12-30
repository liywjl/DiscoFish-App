import { sequence } from "../sequence";

export function CurrentMotif() {
	return (
		<g className="slide" fill="none" stroke="currentColor" strokeWidth="3">
			{sequence(21).map((i) => (
				<path
					key={i}
					d={`M${-150 + i * 22} -20C${250 + i * 13} 50 ${-100 + i * 16} 225 ${180 + i * 22} 330`}
					opacity={0.4 + (i % 3) * 0.25}
				/>
			))}
			<circle cx="286" cy="87" r="33" fill="var(--pop)" stroke="none" />
		</g>
	);
}
