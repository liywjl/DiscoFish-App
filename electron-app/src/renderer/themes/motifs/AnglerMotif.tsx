export function AnglerMotif() {
	return (
		<g className="float">
			<path
				d="M248 127C273 17 134 22 135 95"
				fill="none"
				stroke="currentColor"
				strokeWidth="4"
			/>
			<circle
				className="breathe"
				cx="135"
				cy="100"
				r="26"
				fill="var(--pop)"
				opacity=".14"
			/>
			<circle cx="135" cy="100" r="11" fill="var(--pop)" />
			<path
				d="M100 192C114 110 267 86 303 168L349 131V230L302 196C244 272 146 257 100 192Z"
				fill="currentColor"
			/>
			<path d="M100 192L153 169L137 207Z" fill="var(--sea)" />
			<circle cx="190" cy="162" r="14" fill="var(--sea)" />
			<circle cx="187" cy="159" r="5" fill="var(--pop)" />
			<path
				d="M240 163Q261 191 230 219"
				fill="none"
				stroke="var(--sea)"
				strokeWidth="3"
			/>
		</g>
	);
}
