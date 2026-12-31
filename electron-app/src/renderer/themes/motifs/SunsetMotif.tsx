import { sequence } from "../sequence";

export function SunsetMotif() {
	return (
		<>
			<circle cx="200" cy="131" r="89" fill="var(--pop)" />
			<path d="M0 184H400V300H0Z" fill="currentColor" />
			<g className="slide" fill="none" stroke="var(--sea)" strokeWidth="7">
				{sequence(6).map((i) => (
					<path
						key={i}
						d={`M-40 ${193 + i * 22}Q20 ${171 + i * 22} 80 ${193 + i * 22}T200 ${193 + i * 22}T320 ${193 + i * 22}T440 ${193 + i * 22}`}
					/>
				))}
			</g>
			<path
				d="M53 71Q65 59 77 71Q89 59 101 71M302 94Q313 84 324 94Q335 84 346 94"
				fill="none"
				stroke="currentColor"
				strokeWidth="3"
			/>
		</>
	);
}
