import { sequence } from "../sequence";

export function ChartMotif() {
	return (
		<>
			<g fill="none" stroke="currentColor" opacity=".32">
				{sequence(6).map((i) => (
					<path
						key={i}
						d={`M${-90 + i * 22} 0Q${190 + i * 20} 80 ${26 + i * 15} 164T${150 + i * 19} 330`}
					/>
				))}
				<path
					d="M0 75H400M0 150H400M0 225H400M100 0V300M200 0V300M300 0V300"
					strokeDasharray="3 5"
				/>
			</g>
			<circle
				cx="258"
				cy="140"
				r="71"
				fill="var(--sea)"
				stroke="currentColor"
			/>
			<circle cx="258" cy="140" r="60" fill="none" stroke="currentColor" />
			<g className="compass">
				<path d="M258 53L272 140L258 227L244 140Z" fill="var(--pop)" />
				<path d="M171 140L258 126L345 140L258 154Z" fill="currentColor" />
				<path d="M258 53V140H244Z" fill="currentColor" />
			</g>
			<path
				d="M62 235Q107 201 163 250T310 257"
				fill="none"
				stroke="var(--pop)"
				strokeWidth="2"
				strokeDasharray="5 5"
			/>
		</>
	);
}
