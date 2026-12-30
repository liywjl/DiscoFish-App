export function Crab() {
	return (
		<g>
			<g
				fill="none"
				stroke="currentColor"
				strokeWidth="12"
				strokeLinecap="round"
			>
				<path d="M151 185L100 204L79 237M144 167L80 174L57 204M249 185L300 204L321 237M256 167L320 174L343 204M150 151L106 119M250 151L294 119" />
			</g>
			<ellipse cx="200" cy="167" rx="70" ry="51" fill="currentColor" />
			<path
				className="crab-claw crab-claw-left"
				d="M104 133C39 120 56 50 84 48L88 93L123 66C152 103 122 130 104 133"
				fill="currentColor"
			/>
			<path
				className="crab-claw crab-claw-right"
				d="M296 133C361 120 344 50 316 48L312 93L277 66C248 103 278 130 296 133"
				fill="currentColor"
			/>
			<path
				d="M177 133L171 107M223 133L229 107"
				stroke="currentColor"
				strokeWidth="10"
			/>
			<circle cx="171" cy="103" r="12" fill="var(--pop)" />
			<circle cx="229" cy="103" r="12" fill="var(--pop)" />
			<circle cx="172" cy="104" r="4" fill="currentColor" />
			<circle cx="230" cy="104" r="4" fill="currentColor" />
			<path
				d="M184 180Q200 194 216 180"
				fill="none"
				stroke="var(--pop)"
				strokeWidth="3"
			/>
		</g>
	);
}
