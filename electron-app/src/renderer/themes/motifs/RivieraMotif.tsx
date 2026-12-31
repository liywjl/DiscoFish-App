import { sequence } from "../sequence";

export function RivieraMotif() {
	return (
		<>
			<g stroke="currentColor" strokeWidth="20">
				{sequence(10).map((i) => (
					<path
						key={i}
						d={`M${i * 48 - 40} 0L${i * 48 + 80} 300`}
						opacity=".17"
					/>
				))}
			</g>
			<circle cx="211" cy="167" r="102" fill="currentColor" opacity=".2" />
			<g className="rotate">
				<circle cx="200" cy="150" r="101" fill="var(--pop)" />
				{sequence(6).map((i) => (
					<path
						key={i}
						d="M200 150L200 49A101 101 0 0 1 250.5 62.5Z"
						transform={`rotate(${i * 60} 200 150)`}
						fill="var(--sea)"
					/>
				))}
				<circle cx="200" cy="150" r="9" fill="currentColor" />
			</g>
		</>
	);
}
