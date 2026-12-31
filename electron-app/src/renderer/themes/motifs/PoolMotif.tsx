import { sequence } from "../sequence";

export function PoolMotif() {
	return (
		<>
			<g stroke="currentColor" opacity=".2">
				{sequence(11).map((i) => (
					<path key={i} d={`M${i * 40} 0V300M0 ${i * 40}H400`} />
				))}
			</g>
			<g className="float">
				<ellipse
					cx="208"
					cy="187"
					rx="93"
					ry="69"
					fill="currentColor"
					opacity=".15"
				/>
				<circle
					cx="200"
					cy="146"
					r="78"
					fill="none"
					stroke="var(--pop)"
					strokeWidth="43"
				/>
				<circle
					cx="200"
					cy="146"
					r="78"
					fill="none"
					stroke="var(--ink)"
					strokeWidth="44"
					strokeDasharray="48 74.5"
					transform="rotate(-25 200 146)"
				/>
			</g>
			<path
				d="M29 243Q60 226 92 243M300 62Q332 45 362 62"
				fill="none"
				stroke="currentColor"
				strokeWidth="3"
			/>
		</>
	);
}
